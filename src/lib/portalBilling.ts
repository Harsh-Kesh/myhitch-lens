import "server-only";

import { BillingError, BillingUnavailableError, InAppBillingError } from "@/lib/billingErrors";
import { isPlanCode, type BillingInterval, type PlanCode } from "@/lib/plans";
import {
  changePortalPlan,
  createPortalBillingSession,
  createPortalCheckout,
  createPortalPaymentSheet,
  getPortalSubscription,
  updatePortalSubscription,
  verifyPortalCheckoutSession,
  type PortalPaymentsErrorCode,
  type PortalResult,
  type PortalSubscription,
} from "@/lib/portalPayments";
import { lensPrices } from "@/lib/lensPrices";
import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/stripe";
import { syncVerification } from "@/lib/verification";

/**
 * Lens plan billing through the Portal Payments API (no Stripe key in Lens).
 *
 * The Portal owns the Stripe platform, the customer and the subscription; Lens keeps its own Subscription row (the
 * plan someone owns) and updates it from what the Portal says: the Portal's answer to a call, or its signed
 * callback. The plan and interval come from the subscription's `plan_key` (`<plan>_<interval>`, for example
 * `business_year`), never from anything the browser sent. See docs/PORTAL_PAYMENTS_MIGRATION.md.
 */

export type PaidPlan = Exclude<PlanCode, "free">;

// `<plan>_<interval>`, or with `_<8 hex>` for a price NexBoard changed (lensPriceRules.ts)
const PLAN_KEY_RE = /^(creator|professional|business)_(month|year)(?:_[0-9a-f]{8})?$/;

export function portalPlanKey(plan: PaidPlan, interval: BillingInterval): string {
  return `${plan}_${interval}`;
}

export function parsePortalPlanKey(key: unknown): { plan: PaidPlan; interval: BillingInterval } | null {
  const match = typeof key === "string" ? PLAN_KEY_RE.exec(key) : null;
  return match ? { plan: match[1] as PaidPlan, interval: match[2] as BillingInterval } : null;
}

type RowStatus = "active" | "past_due" | "canceled" | "incomplete";

export function mapPortalStatus(status: string): RowStatus {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
      return "canceled";
    default:
      return "incomplete"; // incomplete, incomplete_expired, paused
  }
}

export interface SubscriptionRowData {
  plan: PaidPlan;
  interval: BillingInterval;
  status: RowStatus;
  stripeSubscriptionId: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  extraSeats: number;
  portalPlanKey: string;
}

/**
 * What our Subscription row should say for a subscription the Portal reported on plan `planKey`. Null when it can't
 * be applied: an unknown plan, or a plan change still waiting for the customer's bank (the Portal counts
 * `quantities` against the NEW plan, so `base` is 1 only once the subscription really is on it).
 */
export function rowFromSnapshot(planKey: string, snapshot: PortalSubscription): SubscriptionRowData | null {
  const parsed = parsePortalPlanKey(planKey);
  if (!parsed || !snapshot?.id) return null;
  if (snapshot.quantities?.base !== 1) return null;
  const end = snapshot.current_period_end;
  return {
    plan: parsed.plan,
    interval: parsed.interval,
    status: mapPortalStatus(snapshot.status),
    stripeSubscriptionId: snapshot.id,
    currentPeriodEnd: end ? new Date(end * 1000) : null,
    cancelAtPeriodEnd: !!snapshot.cancel_at_period_end || snapshot.cancel_at != null,
    extraSeats: parsed.plan === "business" ? (snapshot.quantities.seat ?? 0) : 0,
    portalPlanKey: planKey,
  };
}

// ── our own database ────────────────────────────────────────────────────────────────────────────

/** The Auth0 id the Portal knows this user by (the link made when they signed in through MYHitch). */
export async function auth0IdFor(userId: string): Promise<string> {
  const identity = await prisma.platformIdentity.findUnique({ where: { userId }, select: { myhitchId: true } });
  if (!identity) throw new BillingError("Please sign in with your MYHitch account to manage a plan.");
  return identity.myhitchId;
}

/**
 * Write a subscription the Portal reported into our Subscription row. Idempotent: it stores the subscription's
 * state, so running it twice (or from a callback and from the page the buyer returns to) changes nothing. A stale
 * report of a subscription that has ENDED, arriving after the customer moved to another one, is ignored.
 */
export async function applySnapshot(userId: string, planKey: string, snapshot: PortalSubscription): Promise<boolean> {
  const data = rowFromSnapshot(planKey, snapshot);
  if (!data) return false;
  if (data.status === "canceled") {
    const row = await prisma.subscription.findUnique({ where: { userId }, select: { stripeSubscriptionId: true } });
    if (row?.stripeSubscriptionId !== data.stripeSubscriptionId) return false;
  }
  await prisma.subscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  await syncVerification(userId); // the plan may add or remove the Verified badge
  return true;
}

/** A canceled/ended subscription drops back to Free, but only when it IS the one our row is tied to. */
export async function endSubscription(userId: string, subscriptionId: string): Promise<boolean> {
  const row = await prisma.subscription.findUnique({ where: { userId }, select: { stripeSubscriptionId: true } });
  if (!row || row.stripeSubscriptionId !== subscriptionId) return false;
  await prisma.subscription.update({
    where: { userId },
    data: { plan: "free", status: "canceled", cancelAtPeriodEnd: false, interval: null, extraSeats: 0 },
  });
  await syncVerification(userId);
  return true;
}

/** The user's own paid subscription as our row has it, or null (free, or a plan switched on without payment). */
export async function ownPlanKey(userId: string): Promise<{ planKey: string; plan: PaidPlan; interval: BillingInterval; status: string } | null> {
  const row = await prisma.subscription.findUnique({
    where: { userId },
    select: { plan: true, interval: true, status: true, stripeSubscriptionId: true, portalPlanKey: true },
  });
  if (!row || !row.stripeSubscriptionId || !row.interval || !isPlanCode(row.plan) || row.plan === "free") return null;
  return { planKey: row.portalPlanKey ?? portalPlanKey(row.plan, row.interval), plan: row.plan, interval: row.interval, status: row.status };
}

// ── the Portal's refusals, in words a customer can read ─────────────────────────────────────────

function refusal(code: PortalPaymentsErrorCode, status: number, fallback: string): BillingError {
  console.error("[portal billing] the Portal refused", { code, status });
  switch (code) {
    case "invalid_state":
      return new BillingError("This plan can't be changed right now. If a payment is overdue, update your card in Manage billing first.");
    case "not_found":
      return new BillingError("We couldn't find your subscription.");
    case "invalid_request":
      return new BillingError(fallback);
    case "stripe_error":
      return new BillingError("The payment didn't go through. Please check your card and try again.");
    default:
      // unavailable, unauthorized, app_inactive, ...: nothing the customer can fix, and nothing to fall back to.
      return new BillingUnavailableError();
  }
}

function unwrap<T>(result: PortalResult<T>, fallback: string): T {
  if (result.ok) return result.data;
  throw refusal(result.code, result.status, fallback);
}

// ── buying and managing a plan on the web ───────────────────────────────────────────────────────

/** A Checkout URL for a plan. The price is the Portal's (looked up by `plan_key`), never the browser's. */
export async function createCheckoutUrlViaPortal(userId: string, plan: PaidPlan, interval: BillingInterval): Promise<string> {
  const auth0UserId = await auth0IdFor(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true } });
  const base = appBaseUrl();
  const planKey = (await lensPrices()).offer(plan, interval).portalPlanKey;
  const data = unwrap(
    await createPortalCheckout({
      auth0_user_id: auth0UserId,
      plan_key: planKey,
      ...(user?.email ? { email: user.email } : {}),
      ...(user?.displayName ? { name: user.displayName } : {}),
      success_url: `${base}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/pricing`,
      metadata: { lensUserId: userId, plan, interval },
    }),
    "Couldn't start checkout. Please try again.",
  );
  if (data.resumed && data.subscription) {
    // They had this plan and had cancelled it: it simply carries on, nothing is charged.
    await applySnapshot(userId, planKey, data.subscription);
    return `${base}/billing?upgraded=1`;
  }
  if (!data.url) throw new BillingError("Couldn't start checkout. Please try again.");
  return data.url;
}

/** Activate the plan for a completed Checkout Session (the page the buyer returns to). */
export async function activateFromPortalSession(sessionId: string, userId: string): Promise<PaidPlan> {
  const data = unwrap(await verifyPortalCheckoutSession(sessionId), "This checkout isn't valid.");
  if (data.session.metadata?.lensUserId !== userId) throw new BillingError("This checkout belongs to a different account.");
  if (data.session.status !== "complete") throw new BillingError("This checkout wasn't completed.");
  if (!data.subscription || !data.plan_key) throw new BillingError("This checkout has no subscription.");
  await applySnapshot(userId, data.plan_key, data.subscription);
  const row = await prisma.subscription.findUnique({ where: { userId }, select: { plan: true } });
  if (!row || row.plan === "free") throw new BillingError("We couldn't activate your plan yet. Please contact support.");
  return row.plan as PaidPlan;
}

/** URL of the Portal's hosted billing page (card, invoices, cancel) for this user. */
export async function createBillingUrlViaPortal(userId: string): Promise<string> {
  const auth0UserId = await auth0IdFor(userId);
  const data = unwrap(await createPortalBillingSession({ auth0_user_id: auth0UserId, return_url: `${appBaseUrl()}/billing` }), "You don't have a billing account yet.");
  return data.url;
}

/** Set how many extra company users are billed (Business plan), then read the result back into our row. */
export async function setExtraSeatsViaPortal(userId: string, plan: PaidPlan, interval: BillingInterval, count: number): Promise<void> {
  const auth0UserId = await auth0IdFor(userId);
  const planKey = (await ownPlanKey(userId))?.planKey ?? portalPlanKey(plan, interval);
  const data = unwrap(
    await updatePortalSubscription({ auth0_user_id: auth0UserId, plan_key: planKey, action: "set_quantity", item: "seat", quantity: count }),
    "Couldn't change the extra users. Please try again.",
  );
  await applySnapshot(userId, planKey, data.subscription);
}

/** Cancel at the end of the paid period (true), or keep the plan going again (false). */
export async function setCancelAtPeriodEndViaPortal(userId: string, cancel: boolean): Promise<void> {
  const own = await ownPlanKey(userId);
  if (!own || (own.status !== "active" && own.status !== "past_due")) {
    throw new InAppBillingError(409, "You don't have a paid plan to change. Choose a plan first.");
  }
  const auth0UserId = await auth0IdFor(userId);
  const data = unwrap(
    await updatePortalSubscription({ auth0_user_id: auth0UserId, plan_key: own.planKey, action: cancel ? "cancel" : "resume" }),
    "Couldn't update your plan. Please try again.",
  );
  await applySnapshot(userId, own.planKey, data.subscription);
}

/** The card (or wallet) the Portal charges for renewals, when there is one. Never throws. */
export async function defaultPaymentMethodViaPortal(userId: string): Promise<{ brand: string; last4: string } | null> {
  try {
    const own = await ownPlanKey(userId);
    if (!own) return null;
    const result = await getPortalSubscription({ auth0_user_id: await auth0IdFor(userId), plan_key: own.planKey });
    if (!result.ok || !result.data.payment_method) return null;
    return { brand: result.data.payment_method.brand, last4: result.data.payment_method.last4 };
  } catch (error) {
    console.error("[portal billing] default payment method lookup failed", { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

// ── buying and managing a plan inside the MYHitch app (Stripe PaymentSheet) ────────────────────

export interface PaymentSheetKeys {
  publishableKey: string;
  customerId: string;
  ephemeralKey: string;
}

/** A new subscription waiting for its first payment, and what the PaymentSheet needs to take it. */
export async function createInAppSubscriptionViaPortal(
  userId: string,
  plan: PaidPlan,
  interval: BillingInterval,
): Promise<PaymentSheetKeys & { clientSecret: string; subscriptionId: string }> {
  const auth0UserId = await auth0IdFor(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true } });
  const planKey = (await lensPrices()).offer(plan, interval).portalPlanKey;
  const data = unwrap(
    await createPortalPaymentSheet({
      auth0_user_id: auth0UserId,
      plan_key: planKey,
      ...(user?.email ? { email: user.email } : {}),
      ...(user?.displayName ? { name: user.displayName } : {}),
      metadata: { lensUserId: userId, plan, interval, source: "app" },
    }),
    "Couldn't start the payment. Please try again.",
  );
  if ("resumed" in data) {
    await applySnapshot(userId, planKey, data.subscription);
    throw new InAppBillingError(409, "Your plan was set to end and has been resumed.", { code: "resumed" });
  }
  return {
    clientSecret: data.client_secret,
    subscriptionId: data.subscription_id,
    publishableKey: data.publishable_key,
    customerId: data.customer_id,
    ephemeralKey: data.ephemeral_key,
  };
}

/**
 * After the PaymentSheet: read the subscription back into our row (the callback does the same, later). The app only
 * sends the subscription's id, so every plan of ours is asked; the Portal answers only for THIS user's own customer.
 */
export async function confirmInAppSubscriptionViaPortal(userId: string, subscriptionId: string): Promise<void> {
  const auth0UserId = await auth0IdFor(userId);
  const answers = await Promise.all((await lensPrices()).planKeys.map(async (planKey) => ({ planKey, result: await getPortalSubscription({ auth0_user_id: auth0UserId, plan_key: planKey }) })));
  for (const { planKey, result } of answers) {
    if (result.ok && result.data.subscription?.id === subscriptionId) {
      await applySnapshot(userId, planKey, result.data.subscription);
      return;
    }
  }
  if (answers.some(({ result }) => !result.ok && result.code === "unavailable")) throw new BillingUnavailableError();
  throw new InAppBillingError(404, "Subscription not found.");
}

/**
 * Switch a paying customer to another plan or interval: the difference is invoiced now and charged to the saved
 * card. If the bank wants the customer to confirm, the change waits and a 402 carries what the PaymentSheet needs.
 */
export async function changeInAppPlanViaPortal(userId: string, plan: PaidPlan, interval: BillingInterval): Promise<void> {
  const own = await ownPlanKey(userId);
  if (!own || (own.status !== "active" && own.status !== "past_due")) {
    throw new InAppBillingError(409, "You don't have a paid plan to change. Choose a plan first.");
  }
  const toKey = (await lensPrices()).offer(plan, interval).portalPlanKey;
  if (own.plan === plan && own.interval === interval) throw new InAppBillingError(400, "You're already on this plan.");

  const result = await changePortalPlan({ auth0_user_id: await auth0IdFor(userId), from_plan_key: own.planKey, to_plan_key: toKey });
  if (!result.ok) {
    if (result.code === "stripe_error") {
      throw new InAppBillingError(402, "Your card was declined. Update your card in Manage billing and try again.", { code: "card_declined" });
    }
    throw refusal(result.code, result.status, "Couldn't change your plan. Please try again.");
  }
  const { subscription, requires_action: sheet } = result.data;
  if (sheet) {
    throw new InAppBillingError(402, "Your bank needs you to confirm this payment.", {
      clientSecret: sheet.client_secret,
      publishableKey: sheet.publishable_key,
      customerId: sheet.customer_id,
      ephemeralKey: sheet.ephemeral_key,
    });
  }
  await applySnapshot(userId, toKey, subscription);
}

// ── the Portal's signed callback ────────────────────────────────────────────────────────────────

export interface PortalCallbackEvent {
  id?: string;
  type?: string;
  plan_key?: string;
  auth0_user_id?: string | null;
  subscription?: PortalSubscription;
}

export interface CallbackDeps {
  findUserId(auth0UserId: string): Promise<string | null>;
  /** The subscription as it is NOW; "unknown_plan" when the Portal does not know the plan. Throws when it can't tell (retry). */
  fetchLive(auth0UserId: string, planKey: string): Promise<{ subscription: PortalSubscription | null } | "unknown_plan">;
  apply(userId: string, planKey: string, snapshot: PortalSubscription): Promise<boolean>;
  end(userId: string, subscriptionId: string): Promise<boolean>;
}

export const defaultCallbackDeps: CallbackDeps = {
  async findUserId(auth0UserId) {
    const identity = await prisma.platformIdentity.findUnique({ where: { myhitchId: auth0UserId }, select: { userId: true } });
    return identity?.userId ?? null;
  },
  async fetchLive(auth0UserId, planKey) {
    const result = await getPortalSubscription({ auth0_user_id: auth0UserId, plan_key: planKey });
    if (result.ok) return { subscription: result.data.subscription };
    if (result.code === "not_found" || result.code === "invalid_request") return "unknown_plan";
    throw new Error(`The Portal could not report the subscription (${result.code}).`);
  },
  apply: applySnapshot,
  end: endSubscription,
};

/**
 * Apply a subscription event from the Portal. Returns what was done (for the log); THROWS when it could not tell
 * and the Portal (and Stripe behind it) should retry. Events can arrive late or out of order, so an update is never
 * applied from the event's own snapshot: the subscription is read again from the Portal and THAT is written, which
 * makes every event idempotent and an old one harmless.
 */
export async function handlePortalSubscriptionEvent(event: PortalCallbackEvent, deps: CallbackDeps = defaultCallbackDeps): Promise<string> {
  if (event.type !== "subscription.updated" && event.type !== "subscription.deleted" && event.type !== "invoice.payment_failed") return "ignored_type";
  const auth0UserId = event.auth0_user_id;
  const planKey = event.plan_key;
  const subscriptionId = event.subscription?.id;
  if (!auth0UserId || !planKey || !subscriptionId) return "ignored_incomplete";
  if (!parsePortalPlanKey(planKey)) return "ignored_unknown_plan";

  const userId = await deps.findUserId(auth0UserId);
  if (!userId) return "ignored_unknown_user";

  if (event.type === "subscription.deleted") {
    return (await deps.end(userId, subscriptionId)) ? "ended" : "ignored_not_current";
  }

  const live = await deps.fetchLive(auth0UserId, planKey);
  if (live === "unknown_plan") return "ignored_unknown_plan";
  if (!live.subscription) {
    // The Portal no longer has a live subscription for this plan: it ended.
    return (await deps.end(userId, subscriptionId)) ? "ended" : "ignored_not_current";
  }
  return (await deps.apply(userId, planKey, live.subscription)) ? "applied" : "ignored_pending";
}
