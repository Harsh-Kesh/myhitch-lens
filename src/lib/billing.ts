import "server-only";

import { createHash } from "node:crypto";
import type Stripe from "stripe";

import { BillingError, BillingUnavailableError } from "@/lib/billingErrors";
import { ownedOrganizationId } from "@/lib/entitlements";
import { prisma } from "@/lib/prisma";
import {
  activateFromPortalSession,
  auth0IdFor,
  createBillingUrlViaPortal,
  createCheckoutUrlViaPortal,
  ownPlanKey,
  setExtraSeatsViaPortal,
} from "@/lib/portalBilling";
import { portalIsTestEnvironment, subscriptionsViaPortal, updatePortalSubscription } from "@/lib/portalPayments";
import { appBaseUrl, getBillingStripe } from "@/lib/stripe";
import { MAX_EXTRA_SEATS, PLANS, isPlanCode, type BillingInterval, type PlanCode } from "@/lib/plans";
import { syncVerification } from "@/lib/verification";

export { BillingError, BillingUnavailableError };

/**
 * Lens plan billing. Two ways, chosen by SUBSCRIPTIONS_VIA_PORTAL (rollback is unsetting it):
 *
 *  - "true": through the MYHitch Business Portal (src/lib/portalBilling.ts). Lens holds no Stripe key; the Portal
 *    owns the customer and the subscription and reports changes by signed callback. The plan comes from the
 *    subscription's `plan_key` (`<plan>_<interval>`).
 *  - otherwise: Lens's own Stripe account, as before. The source of truth for what someone owns is Stripe's
 *    subscription, read back from Stripe whenever we update our Subscription row (checkout success, webhook). The
 *    plan and interval are derived from the subscription's PRICE (its lookup key `lens_<plan>_<interval>`).
 *
 * Either way nothing the browser sends decides what is charged.
 */

export type PaidPlan = Exclude<PlanCode, "free">;

export function isPaidPlan(value: unknown): value is PaidPlan {
  return isPlanCode(value) && value !== "free";
}

export function isInterval(value: unknown): value is BillingInterval {
  return value === "month" || value === "year";
}

export function priceLookupKey(plan: PaidPlan, interval: BillingInterval): string {
  return `lens_${plan}_${interval}`;
}

const LOOKUP_RE = /^lens_(creator|professional|business)_(month|year)$/;
export const SEAT_RE = /^lens_business_extra_seat_(month|year)$/;

/** Price key of the "extra company user" add-on; it must bill on the plan's own interval. */
export function seatLookupKey(interval: BillingInterval): string {
  return `lens_business_extra_seat_${interval}`;
}

export function parseLookupKey(key: string | null | undefined): { plan: PaidPlan; interval: BillingInterval } | null {
  const match = key ? LOOKUP_RE.exec(key) : null;
  return match ? { plan: match[1] as PaidPlan, interval: match[2] as BillingInterval } : null;
}

export function requireStripe(): Stripe {
  const stripe = getBillingStripe();
  if (!stripe) throw new BillingError("Billing isn't set up yet. Please try again later.");
  return stripe;
}

export async function findPriceId(stripe: Stripe, plan: PaidPlan, interval: BillingInterval): Promise<string> {
  const prices = await stripe.prices.list({ lookup_keys: [priceLookupKey(plan, interval)], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new BillingError("This plan isn't available to purchase yet.");
  return price.id;
}

/** The customer's Stripe customer id, creating the customer (and our row) on first use. */
export async function ensureCustomer(stripe: Stripe, userId: string): Promise<string> {
  const existing = await prisma.subscription.findUnique({ where: { userId }, select: { stripeCustomerId: true } });
  if (existing?.stripeCustomerId) return existing.stripeCustomerId;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true } });
  if (!user) throw new BillingError("Account not found.");
  const customer = await stripe.customers.create({
    email: user.email,
    name: user.displayName,
    metadata: { lensUserId: userId },
  });
  await prisma.subscription.upsert({
    where: { userId },
    update: { stripeCustomerId: customer.id },
    create: { userId, stripeCustomerId: customer.id }, // plan "free", status "incomplete": grants nothing yet
  });
  return customer.id;
}

/**
 * True when the user pays for a plan through Stripe (so they should change it in the
 * billing portal). A plan switched on without payment (test mode, below) has no
 * Stripe subscription and does not count: it can still be replaced by buying one.
 */
export async function hasActivePaidPlan(userId: string): Promise<boolean> {
  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { plan: true, status: true, stripeSubscriptionId: true },
  });
  return !!sub && !!sub.stripeSubscriptionId && sub.plan !== "free" && (sub.status === "active" || sub.status === "past_due");
}

/** A live-mode Stripe key: a secret key (sk_live_) or a restricted key (rk_live_). */
export function isLiveStripeKey(key: string | undefined): boolean {
  return /^(sk|rk)_live_/.test((key ?? "").trim());
}

/** A plan switched on without payment lasts this long, then needs switching on again. */
export const TEST_PLAN_DAYS = 30;

/**
 * TEST MODE: let people switch plan without paying, to try each package's benefits.
 * Off unless ALLOW_FREE_PLAN_SWITCH=true, and refused outright when Stripe is in
 * live mode, so it cannot hand out paid plans on a real-money deployment even if
 * the flag is left on by mistake. Turn it off (and rely on checkout) to go live.
 */
export function freePlanSwitchEnabled(): boolean {
  if (subscriptionsViaPortal()) {
    // No Stripe key here to tell test from live, so ask where the Portal is: only a development Portal qualifies.
    if (!portalIsTestEnvironment()) return false;
  } else if (isLiveStripeKey(process.env.STRIPE_SECRET_KEY)) {
    return false;
  }
  return process.env.ALLOW_FREE_PLAN_SWITCH === "true";
}

/** Put a user on any plan with no payment (only when test mode is on, never with a live Stripe key). */
export async function switchPlanWithoutPayment(userId: string, plan: PlanCode): Promise<void> {
  if (!freePlanSwitchEnabled()) throw new BillingError("Switching plans without payment isn't enabled.");
  if (!isPlanCode(plan)) throw new BillingError("Choose a valid plan.");

  const current = await prisma.subscription.findUnique({
    where: { userId },
    select: { stripeSubscriptionId: true, status: true },
  });
  // The account may hold a Stripe TEST subscription from trying checkout. Leaving it
  // running would keep billing it in the background while the plan says something else,
  // so end it first. This can only run in test mode: freePlanSwitchEnabled() above
  // refuses a live key, so a real customer's subscription is never cancelled here.
  if (subscriptionsViaPortal()) {
    // Through the Portal the subscription can only be set to END at the close of its period (no more charges after
    // that); our row stops pointing at it below, so its later "ended" callback is ignored.
    const own = await ownPlanKey(userId);
    if (own && (own.status === "active" || own.status === "past_due")) {
      const result = await updatePortalSubscription({
        auth0_user_id: await auth0IdFor(userId),
        plan_key: own.planKey,
        action: "cancel",
      });
      if (!result.ok && result.code !== "not_found") {
        console.error("[billing] could not end the test subscription", { code: result.code });
        throw new BillingError("Couldn't end your current test subscription. Please try again shortly.");
      }
    }
  } else if (current?.stripeSubscriptionId && (current.status === "active" || current.status === "past_due")) {
    const stripe = getBillingStripe();
    if (!stripe) throw new BillingError("Couldn't end your current test subscription. Please try again shortly.");
    try {
      await stripe.subscriptions.cancel(current.stripeSubscriptionId);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "resource_missing") {
        console.error("[billing] could not cancel the test subscription", { error: error instanceof Error ? error.message : String(error) });
        throw new BillingError("Couldn't end your current test subscription. Please try again shortly.");
      }
      // Already gone in Stripe: nothing to cancel.
    }
  }

  const data = {
    plan,
    status: "active" as const,
    interval: null,
    stripeSubscriptionId: null,
    stripePriceId: null,
    // No payment, so the plan simply runs out after a while (a free plan has no end).
    currentPeriodEnd: plan === "free" ? null : new Date(Date.now() + TEST_PLAN_DAYS * 24 * 3600_000),
    cancelAtPeriodEnd: false,
    extraSeats: 0,
  };
  await prisma.subscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  console.info("[billing] plan switched without payment", { userId, plan });
  await syncVerification(userId); // the plan may add or remove the Verified badge
}

/** Create a Stripe Checkout Session for a plan and return its URL. */
export async function createCheckoutUrl(userId: string, plan: PaidPlan, interval: BillingInterval): Promise<string> {
  if (subscriptionsViaPortal()) return createCheckoutUrlViaPortal(userId, plan, interval);
  const stripe = requireStripe();
  const [priceId, customer] = await Promise.all([findPriceId(stripe, plan, interval), ensureCustomer(stripe, userId)]);

  // Two tabs (or a double click) must not end in two subscriptions. Ask Stripe itself, since our row may not have
  // caught up with a checkout that just finished, and close any checkout still open so only this newest one can pay.
  const live = await stripe.subscriptions.list({ customer, status: "all", limit: 10 });
  if (live.data.some((s) => s.status === "active" || s.status === "trialing" || s.status === "past_due")) {
    throw new BillingError("You already have a paid plan. Use Manage billing to change or cancel it.");
  }
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 10 });
  await Promise.all(
    open.data.map((s) =>
      stripe.checkout.sessions.expire(s.id).catch((e: unknown) => console.warn("[billing] couldn't close an old checkout", { error: e instanceof Error ? e.message : String(e) })),
    ),
  );

  const base = appBaseUrl();
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    allow_promotion_codes: true,
    // This Stripe account has "Managed Payments" (Stripe as merchant of record) on by
    // default, which needs a product tax code on every product. Lens sells as itself,
    // so opt out per session. Whether to move to Managed Payments is a business/tax
    // decision to make deliberately, not something checkout should silently depend on.
    ...({ managed_payments: { enabled: false } } as Record<string, unknown>),
    metadata: { lensUserId: userId, plan, interval },
    subscription_data: { metadata: { lensUserId: userId, plan, interval } },
    success_url: `${base}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pricing`,
  });
  if (!session.url) throw new BillingError("Couldn't start checkout. Please try again.");
  return session.url;
}

/**
 * Checkout for [userId], as the pricing page starts it (and the MYHitch app):
 * the plan and interval are validated against the catalogue, someone already
 * paying is sent to the billing portal instead, and the price is looked up on
 * the server. `status` is the HTTP status the hub answers with.
 */
export async function startCheckoutFor(
  userId: string,
  plan: unknown,
  interval: unknown,
): Promise<{ url: string } | { error: string; status: number }> {
  if (!isPaidPlan(plan) || !isInterval(interval)) return { error: "Choose a valid plan.", status: 400 };
  try {
    if (await hasActivePaidPlan(userId)) {
      return { error: "You already have a paid plan. Use Manage billing to change or cancel it.", status: 409 };
    }
    return { url: await createCheckoutUrl(userId, plan, interval) };
  } catch (error) {
    if (error instanceof BillingUnavailableError) return { error: error.message, status: 503 };
    if (error instanceof BillingError) return { error: error.message, status: 400 };
    console.error("[billing] checkout failed", { error: error instanceof Error ? error.message : String(error) });
    // 503, never 502/504: the proxy in front of the apps replaces those with its own page.
    return { error: "Couldn't start checkout. Please try again shortly.", status: 503 };
  }
}

function mapStatus(status: Stripe.Subscription.Status): "active" | "past_due" | "canceled" | "incomplete" {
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

/**
 * Write a Stripe subscription into our Subscription row (idempotent; safe to run
 * from the success page and from webhooks in any order, because it always stores
 * the subscription's current state). Returns the Lens user id it belongs to.
 */
export async function syncSubscription(subscription: Stripe.Subscription): Promise<string | null> {
  // A Business subscription can carry two items: the plan and the extra-users add-on.
  const item = subscription.items.data.find((i) => parseLookupKey(i.price.lookup_key));
  const parsed = parseLookupKey(item?.price.lookup_key);
  if (!item || !parsed) return null; // not one of our plans
  const seatItem = subscription.items.data.find((i) => SEAT_RE.test(i.price.lookup_key ?? ""));

  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const userId =
    subscription.metadata?.lensUserId ??
    (await prisma.subscription.findFirst({ where: { stripeCustomerId: customerId }, select: { userId: true } }))?.userId;
  if (!userId) return null;

  // A stale event for a subscription that has ENDED, arriving after the customer moved
  // to something else (a new purchase or a plan switched on without payment), is ignored.
  const row = await prisma.subscription.findUnique({ where: { userId }, select: { stripeSubscriptionId: true } });
  const ended = subscription.status === "canceled" || subscription.status === "incomplete_expired";
  if (ended && row?.stripeSubscriptionId !== subscription.id) return userId;

  // Where the period end lives depends on the Stripe API version.
  const periodEndSeconds =
    (item as unknown as { current_period_end?: number }).current_period_end ??
    (subscription as unknown as { current_period_end?: number }).current_period_end;

  const data = {
    plan: parsed.plan,
    interval: parsed.interval,
    status: mapStatus(subscription.status),
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscription.id,
    stripePriceId: item.price.id,
    currentPeriodEnd: periodEndSeconds ? new Date(periodEndSeconds * 1000) : null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    extraSeats: parsed.plan === "business" ? (seatItem?.quantity ?? 0) : 0,
  };
  await prisma.subscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });

  // The plan may add or remove the Verified badge.
  await syncVerification(userId);
  return userId;
}

/** A canceled/ended subscription drops back to Free (we keep the row and its Stripe ids). */
export async function markSubscriptionEnded(subscription: Stripe.Subscription): Promise<void> {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const row = await prisma.subscription.findFirst({
    where: { OR: [{ stripeSubscriptionId: subscription.id }, { stripeCustomerId: customerId }] },
    select: { userId: true, stripeSubscriptionId: true },
  });
  // Only act when this IS the subscription our row is tied to. An old one ending after the
  // customer moved on (a new purchase, or a plan switched on without payment) must not
  // knock them back to Free.
  if (!row || row.stripeSubscriptionId !== subscription.id) return;
  await prisma.subscription.update({
    where: { userId: row.userId },
    data: { plan: "free", status: "canceled", cancelAtPeriodEnd: false, interval: null, extraSeats: 0 },
  });
  await syncVerification(row.userId);
}

/**
 * Keeps one paid plan invoice for NexBoard's revenue ledger (SubscriptionPayment, GET /api/nexboard/transactions): the
 * amount paid and Stripe's tax on it. Keyed by a hash of the invoice id, so a redelivered event changes nothing, and
 * no Stripe id is stored. Call after syncSubscription, so the Subscription row has this Stripe subscription.
 */
export async function recordSubscriptionPayment(invoice: Stripe.Invoice, stripeSubscriptionId: string): Promise<void> {
  const paid = invoice.amount_paid ?? 0;
  if (paid <= 0) return;
  const sub = await prisma.subscription.findFirst({ where: { stripeSubscriptionId }, select: { id: true, plan: true, interval: true } });
  if (!sub || sub.plan === "free") return;
  // Stripe's tax: `tax` on older API versions, `total_taxes[]` on newer ones; none unless Stripe Tax is on.
  const loose = invoice as unknown as { tax?: number | null; total_taxes?: { amount: number }[] | null };
  const tax = loose.tax ?? (loose.total_taxes ?? []).reduce((n, t) => n + (t.amount ?? 0), 0);
  const paidAt = invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : new Date();
  const id = createHash("sha256").update(`lens-invoice:${invoice.id}`).digest("hex").slice(0, 32);
  await prisma.subscriptionPayment.upsert({
    where: { id },
    update: {},
    create: { id, subscriptionId: sub.id, plan: sub.plan, interval: sub.interval, grossCents: paid, taxCents: Math.max(0, tax), currency: (invoice.currency ?? "aud").toUpperCase(), paidAt },
  });
}

/**
 * Activate the plan for a completed Checkout Session. Used by the success page.
 * The session must belong to THIS user, and must have produced a paid subscription.
 */
export async function activateFromCheckoutSession(sessionId: string, userId: string): Promise<PaidPlan> {
  if (subscriptionsViaPortal()) return activateFromPortalSession(sessionId, userId);
  const stripe = requireStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });

  if (session.client_reference_id !== userId) throw new BillingError("This checkout belongs to a different account.");
  if (session.mode !== "subscription" || !session.subscription || typeof session.subscription === "string") {
    throw new BillingError("This checkout has no subscription.");
  }
  if (session.status !== "complete") throw new BillingError("This checkout wasn't completed.");

  await syncSubscription(session.subscription);
  const row = await prisma.subscription.findUnique({ where: { userId }, select: { plan: true } });
  if (!row || row.plan === "free") throw new BillingError("We couldn't activate your plan yet. Please contact support.");
  return row.plan as PaidPlan;
}

/** Find (or create once) the Stripe Billing Portal configuration Lens uses. */
async function portalConfigurationId(stripe: Stripe): Promise<string> {
  const configs = await stripe.billingPortal.configurations.list({ active: true, limit: 20 });
  const ours = configs.data.find((c) => c.metadata?.app === "lens");
  if (ours) return ours.id;

  const products: { product: string; prices: string[] }[] = [];
  for (const plan of ["creator", "professional", "business"] as const) {
    const prices = await stripe.prices.list({
      lookup_keys: [priceLookupKey(plan, "month"), priceLookupKey(plan, "year")],
      active: true,
    });
    if (prices.data.length) {
      products.push({ product: String(prices.data[0].product), prices: prices.data.map((p) => p.id) });
    }
  }

  const created = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "Manage your MYHitch Lens plan" },
    default_return_url: `${appBaseUrl()}/billing`,
    metadata: { app: "lens" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "name", "address"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      subscription_update: {
        enabled: products.length > 0,
        default_allowed_updates: ["price"],
        proration_behavior: "create_prorations",
        ...(products.length > 0 ? { products } : {}),
      },
    },
  });
  return created.id;
}

/** URL of a Stripe Billing Portal session for this customer. */
export async function createPortalUrl(userId: string): Promise<string> {
  if (subscriptionsViaPortal()) return createBillingUrlViaPortal(userId);
  const stripe = requireStripe();
  const row = await prisma.subscription.findUnique({ where: { userId }, select: { stripeCustomerId: true } });
  if (!row?.stripeCustomerId) throw new BillingError("You don't have a billing account yet.");
  const session = await stripe.billingPortal.sessions.create({
    customer: row.stripeCustomerId,
    configuration: await portalConfigurationId(stripe),
    return_url: `${appBaseUrl()}/billing`,
  });
  return session.url;
}


/**
 * Set how many extra company users the owner pays for (Business plan). Changes the
 * live Stripe subscription (prorated), then reads it back so our row matches.
 * Refuses to go below the seats already in use.
 */
export async function setExtraSeats(userId: string, count: number): Promise<void> {
  if (!Number.isInteger(count) || count < 0 || count > MAX_EXTRA_SEATS) {
    throw new BillingError(`Choose between 0 and ${MAX_EXTRA_SEATS} extra users.`);
  }
  const orgId = await ownedOrganizationId(userId);
  const row = await prisma.subscription.findUnique({
    where: { userId },
    select: { plan: true, status: true, interval: true, stripeSubscriptionId: true },
  });
  if (!orgId || !row || row.plan !== "business" || row.status !== "active" || !row.stripeSubscriptionId || !row.interval) {
    throw new BillingError("Extra users are part of an active Lens Business plan.");
  }

  const [members, pending] = await Promise.all([
    prisma.orgMembership.count({ where: { orgId } }),
    prisma.orgInvite.count({ where: { orgId, acceptedAt: null } }),
  ]);
  const minimum = Math.max(0, members + pending - PLANS.business.entitlements.includedSeats);
  if (count < minimum) {
    throw new BillingError(`${members + pending} seats are in use (members and pending invites). Remove some before reducing below ${minimum} extra.`);
  }

  if (subscriptionsViaPortal()) {
    await setExtraSeatsViaPortal(userId, row.plan, row.interval, count);
    return;
  }
  const stripe = requireStripe();
  const seatPriceId = await priceIdByKey(stripe, seatLookupKey(row.interval));
  const subscription = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
  const existing = subscription.items.data.find((i) => i.price.id === seatPriceId);

  const items: Stripe.SubscriptionUpdateParams.Item[] = [];
  if (count === 0 && existing) items.push({ id: existing.id, deleted: true });
  else if (count > 0 && existing) items.push({ id: existing.id, quantity: count });
  else if (count > 0) items.push({ price: seatPriceId, quantity: count });
  if (items.length === 0) return; // nothing to change

  const updated = await stripe.subscriptions.update(subscription.id, { items, proration_behavior: "create_prorations" });
  await syncSubscription(updated);
}

export async function priceIdByKey(stripe: Stripe, key: string): Promise<string> {
  const prices = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (!prices.data[0]) throw new BillingError("Extra users aren't available to purchase yet.");
  return prices.data[0].id;
}
