import "server-only";

import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { AD_CATALOG, AD_HOLD_DAYS, bookableIssues, isAdFormat, issueLabel, spaceLeft } from "@/lib/adCatalog";
import { freePlanSwitchEnabled } from "@/lib/billing";
import { BillingError } from "@/lib/billingErrors";
import { getPlanCode, startOfCurrentMonth } from "@/lib/entitlements";
import { articleFees } from "@/lib/lensPrices";
import { auth0IdFor } from "@/lib/portalBilling";
import {
  cancelPortalPlatformIntent,
  createPortalPlatformIntent,
  getPortalPlatformIntent,
  platformPaymentOutcome,
  portalPaymentsConfigured,
  subscriptionsViaPortal,
  type PortalPaymentsErrorCode,
} from "@/lib/portalPayments";
import { prisma } from "@/lib/prisma";
import { mintProvenance } from "@/lib/provenance";
import { TIER_LABEL, countByTier, isPublishTier, packageOptions, type PackageOption } from "@/lib/publishPackages";
import { announcePublished } from "@/lib/scheduledPublishing";
import { appBaseUrl, getBillingStripe } from "@/lib/stripe";

/**
 * Orders for one-time purchases (developer specification v1.0, sections 4 and 7): publishing an approved article in a
 * paid package, and an approved advertisement. One order per thing; its amount is locked when it is created and never
 * taken from the browser; it is paid only on the payment provider's word (Stripe's webhook or a verified Checkout
 * Session), and fulfilling it twice does nothing the second time.
 *
 * Where the money goes, in this order:
 *  1. The Business Portal, the same way the plans are billed (ordersViaPortal): a one-time "platform fee" on the
 *     Portal's Stripe account, paid on Lens's own /pay/<order> page with Stripe's Payment Element. Lens holds no Stripe
 *     key; the payment is confirmed by asking the Portal, never the browser.
 *  2. Lens's own Stripe account (STRIPE_SECRET_KEY): Stripe Checkout in payment mode, confirmed by the webhook.
 *  3. Neither: a development deployment pays with the test button (testPaymentsOn); anywhere else the payment is
 *     refused, so nothing is published unpaid.
 */

export { payPerArticleOn } from "@/lib/publishPackages";

/**
 * True when one-time payments go through the Portal: wherever plans are billed through it (SUBSCRIPTIONS_VIA_PORTAL)
 * and it is configured. ORDERS_VIA_PORTAL=false turns just this off (rollback).
 */
export function ordersViaPortal(): boolean {
  return process.env.ORDERS_VIA_PORTAL !== "false" && subscriptionsViaPortal() && portalPaymentsConfigured();
}

/** True when this deployment can take the payment by card. */
export function cardPaymentsOn(): boolean {
  return ordersViaPortal() || !!getBillingStripe();
}

/**
 * True when a payment may be marked paid without taking money (development only): never while Lens can take cards, and
 * only where the free plan switch is on (a development Portal) or LENS_TEST_PAYMENTS=true is set on that deployment.
 * Never set LENS_TEST_PAYMENTS on a live deployment: articles and ads would go through unpaid.
 */
export function testPaymentsOn(): boolean {
  if (cardPaymentsOn()) return false;
  return freePlanSwitchEnabled() || process.env.LENS_TEST_PAYMENTS === "true";
}

export type PayStart = { url: string } | { paid: true } | { error: string };

const ref = (id: string) => createHash("sha256").update(`lens-order:${id}`).digest("hex").slice(0, 32);

type OrderRow = { id: string; userId: string; description: string; amountCents: number; status: string; stripeSessionId: string | null };

/** The open order for [where], or a new one; the unique index allows one open-or-paid order per article / ad. */
async function openOrder(where: { articleId: string } | { adBookingId: string }, create: () => Prisma.PublicationOrderUncheckedCreateInput): Promise<OrderRow> {
  const live = await prisma.publicationOrder.findFirst({ where: { ...where, status: { in: ["awaiting", "paid"] } } });
  if (live) return live;
  try {
    return await prisma.publicationOrder.create({ data: create() });
  } catch (e) {
    // created at the same moment by another tab or a double click: use that one
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await prisma.publicationOrder.findFirst({ where: { ...where, status: { in: ["awaiting", "paid"] } } });
      if (again) return again;
    }
    throw e;
  }
}

/** Takes the payment for [order]: Stripe Checkout, the dev test button, or a refusal. */
async function payOrder(order: OrderRow, back: { success: string; cancel: string }, email?: string | null): Promise<PayStart> {
  if (order.status === "paid") {
    await fulfilOrder(order.id, { provider: "stripe" });
    return { paid: true };
  }
  if (ordersViaPortal()) {
    // Paid already (the browser closed before coming back)? Then it's done; otherwise pay on Lens's own page.
    if ((await settlePortalOrder(order)) === "paid") return { paid: true };
    return { url: `/pay/${order.id}` };
  }
  const stripe = getBillingStripe();
  if (stripe) {
    // A session already open for this order is reused, so two clicks can't take two payments.
    if (order.stripeSessionId) {
      const open = await stripe.checkout.sessions.retrieve(order.stripeSessionId).catch(() => null);
      if (open?.status === "open" && open.url) return { url: open.url };
      if (open?.payment_status === "paid") {
        await fulfilOrder(order.id, { provider: "stripe", sessionId: open.id });
        return { paid: true };
      }
    }
    const base = appBaseUrl();
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: order.userId,
        ...(email ? { customer_email: email } : {}),
        line_items: [{ quantity: 1, price_data: { currency: "aud", unit_amount: order.amountCents, product_data: { name: order.description.slice(0, 250) } } }],
        metadata: { lensOrderId: order.id },
        payment_intent_data: { metadata: { lensOrderId: order.id } },
        success_url: `${base}${back.success}${back.success.includes("?") ? "&" : "?"}order=${order.id}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${base}${back.cancel}`,
      },
      { idempotencyKey: `lens-order-${order.id}-${Date.now()}` },
    );
    await prisma.publicationOrder.update({ where: { id: order.id }, data: { stripeSessionId: session.id } });
    return session.url ? { url: session.url } : { error: "Payment couldn't start. Please try again." };
  }
  if (testPaymentsOn()) {
    await fulfilOrder(order.id, { provider: "test" });
    return { paid: true };
  }
  return { error: "Card payments aren't switched on on this site yet, so this can't be paid now. MYHitch support can help." };
}

/**
 * Marks [orderId] paid and does what it was for (publishes the article, books the ad). Safe to call any number of
 * times: the order is claimed once, and publishing and booking only move things that are still waiting.
 */
export async function fulfilOrder(orderId: string, by: { provider: "stripe" | "portal" | "test"; sessionId?: string; paymentId?: string }): Promise<boolean> {
  await prisma.publicationOrder.updateMany({
    where: { id: orderId, status: "awaiting" },
    data: { status: "paid", paidAt: new Date(), provider: by.provider, ...(by.sessionId ? { stripeSessionId: by.sessionId } : {}), ...(by.paymentId ? { paymentRef: ref(by.paymentId) } : {}) },
  });
  const order = await prisma.publicationOrder.findUnique({ where: { id: orderId }, select: { status: true, articleId: true, adBookingId: true } });
  if (order?.status !== "paid") return false;
  if (order.articleId) await publishPaidArticle(order.articleId);
  if (order.adBookingId) await bookPaidAd(order.adBookingId);
  return true;
}

/** After Stripe Checkout sends the buyer back: confirm the session with Stripe (never the URL) and fulfil. */
export async function confirmCheckoutReturn(orderId: string, sessionId: string, userId: string): Promise<"paid" | "pending" | "invalid"> {
  const order = await prisma.publicationOrder.findUnique({ where: { id: orderId }, select: { userId: true, status: true } });
  if (!order || order.userId !== userId) return "invalid";
  if (order.status === "paid") return "paid";
  const stripe = getBillingStripe();
  if (!stripe) return "invalid";
  const session = await stripe.checkout.sessions.retrieve(sessionId).catch(() => null);
  if (!session || session.metadata?.lensOrderId !== orderId || session.mode !== "payment") return "invalid";
  if (session.payment_status !== "paid") return "pending";
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  await fulfilOrder(orderId, { provider: "stripe", sessionId: session.id, paymentId: pi ?? session.id });
  return "paid";
}

/** Stripe webhook: a Checkout Session in payment mode for a Lens order. Returns false when it isn't one. */
export async function handleOrderCheckout(session: { id: string; mode: string | null; payment_status: string | null; metadata: Record<string, string> | null; payment_intent: unknown }): Promise<boolean> {
  const orderId = session.metadata?.lensOrderId;
  if (session.mode !== "payment" || !orderId) return false;
  if (session.payment_status !== "paid") return true; // paid later: checkout.session.async_payment_succeeded
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent as { id?: string } | null)?.id;
  await fulfilOrder(orderId, { provider: "stripe", sessionId: session.id, paymentId: pi ?? session.id });
  return true;
}

// --- Paying through the Portal (one-time "platform fee" to MYHitch) -----------------------------------------------
// The order's current PaymentIntent id (pi_...) is kept in `stripeSessionId`: one payment at a time per order. A new
// one is made only after the previous one is known to be unpaid and has been cancelled, so two tabs or two clicks
// can never both be charged.

/** Where the buyer lands after paying for [order]. */
function returnPathFor(order: { articleId: string | null }): string {
  return order.articleId ? "/submit-article/paid" : "/advertise/paid";
}

function portalRefusal(code: PortalPaymentsErrorCode): string {
  switch (code) {
    case "fee_too_high":
      // The Portal's ceiling for Lens (payment_apps.platform_charge_max_cents) is below this amount, or still 0.
      console.error("[orders] the Portal refused a one-time payment: Lens's platform charge ceiling is too low");
      return "Card payments for this amount aren't switched on yet. MYHitch support can help.";
    case "stripe_error":
      return "The payment couldn't start. Please try again.";
    default:
      return "Payments are temporarily unavailable. Please try again in a few minutes.";
  }
}

/**
 * Brings [order] up to date with its current Portal payment: fulfils it when paid. "open" means a payment is still
 * waiting for the buyer; "none" that there is none (or it was cancelled or failed).
 */
async function settlePortalOrder(order: { id: string; stripeSessionId: string | null }): Promise<"paid" | "processing" | "open" | "none"> {
  const pi = order.stripeSessionId;
  if (!pi?.startsWith("pi_")) return "none";
  const res = await getPortalPlatformIntent(pi);
  if (!res.ok) return res.code === "not_found" ? "none" : "open"; // can't tell: don't start a second payment
  const outcome = platformPaymentOutcome(res.data.payment_intent.status);
  if (outcome === "paid") {
    await fulfilOrder(order.id, { provider: "portal", paymentId: pi });
    return "paid";
  }
  return outcome === "dead" ? "none" : outcome;
}

/** Is the thing [order] pays for still waiting for its payment? */
async function stillPayable(order: { articleId: string | null; adBookingId: string | null }): Promise<boolean> {
  if (order.articleId) return (await prisma.article.findUnique({ where: { id: order.articleId }, select: { status: true } }))?.status === "approved";
  if (order.adBookingId) return (await prisma.adBooking.findUnique({ where: { id: order.adBookingId }, select: { status: true } }))?.status === "approved";
  return false;
}

export type PortalCheckout =
  | { clientSecret: string; publishableKey: string; livemode: boolean; returnPath: string }
  | { paid: true; returnPath: string }
  | { error: string };

/** The Payment Element's keys for [orderId], bought by [userId]. Starts a new Portal payment, or reports it paid. */
export async function startPortalCheckout(userId: string, orderId: string): Promise<PortalCheckout> {
  if (!ordersViaPortal()) return { error: "Card payments aren't switched on on this site yet." };
  const order = await prisma.publicationOrder.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) return { error: "Payment not found." };
  const returnPath = returnPathFor(order);
  if (order.status === "paid") return { paid: true, returnPath };
  if (order.status !== "awaiting") return { error: "This payment was cancelled. Start again from the Pay button." };

  const now = await settlePortalOrder(order);
  if (now === "paid") return { paid: true, returnPath };
  if (now === "processing") return { error: "Your payment is still being confirmed. Check again in a minute: nothing more will be charged." };
  if (now === "open") {
    const dropped = await cancelPortalPlatformIntent(order.stripeSessionId!);
    if (!dropped.ok) {
      // Taken in another tab a moment ago, or the Portal can't say: never start a second payment.
      if ((await settlePortalOrder(order)) === "paid") return { paid: true, returnPath };
      return { error: portalRefusal(dropped.code) };
    }
  }
  const [payable, auth0UserId, user] = await Promise.all([
    stillPayable(order),
    auth0IdFor(userId).catch((e) => {
      if (e instanceof BillingError) return null;
      throw e;
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
  ]);
  if (!payable) return { error: "This is no longer waiting for payment. Check its status and try again." };
  if (!auth0UserId) return { error: "Please sign in with your MYHitch account to pay." };
  const made = await createPortalPlatformIntent({
    auth0_user_id: auth0UserId,
    amount_cents: order.amountCents,
    currency: "aud",
    capture_method: "automatic",
    ...(user?.email ? { receipt_email: user.email } : {}),
    metadata: { purpose: order.articleId ? "lens_article" : "lens_ad", lensOrderId: order.id, sku: order.sku.slice(0, 100) },
  });
  if (!made.ok) return { error: portalRefusal(made.code) };
  await prisma.publicationOrder.update({ where: { id: order.id }, data: { stripeSessionId: made.data.payment_intent_id } });
  return { clientSecret: made.data.client_secret, publishableKey: made.data.publishable_key, livemode: made.data.livemode, returnPath };
}

/** After the Payment Element: ask the Portal (never the URL) whether [orderId] is paid, and fulfil it if so. */
export async function confirmPortalReturn(orderId: string, userId: string): Promise<"paid" | "pending" | "invalid"> {
  const order = await prisma.publicationOrder.findUnique({ where: { id: orderId }, select: { id: true, userId: true, status: true, stripeSessionId: true } });
  if (!order || order.userId !== userId) return "invalid";
  if (order.status === "paid") return "paid";
  const now = await settlePortalOrder(order);
  return now === "paid" ? "paid" : now === "none" ? "invalid" : "pending";
}

/**
 * The Portal sends no callback for one-time payments, so a buyer who paid and closed the page before coming back is
 * caught up here: [userId]'s open orders with a Portal payment from the last 8 days. Best effort, never throws.
 * True when something was delivered, so a page that read its lists at the same time reads them again.
 */
export async function settleOpenPortalOrders(userId: string): Promise<boolean> {
  if (!ordersViaPortal()) return false;
  try {
    const [open, undelivered] = await Promise.all([
      prisma.publicationOrder.findMany({
        where: { userId, status: "awaiting", stripeSessionId: { startsWith: "pi_" }, updatedAt: { gte: new Date(Date.now() - 8 * 86400_000) } },
        select: { id: true, stripeSessionId: true },
        take: 10,
      }),
      // Paid, but something failed before the ad got its space: book it now (it is booked once, however often this runs).
      prisma.publicationOrder.findMany({
        where: { userId, status: "paid", adBooking: { is: { status: "approved" } } },
        select: { adBookingId: true },
        take: 10,
      }),
    ]);
    const settled = await Promise.all(open.map((o) => settlePortalOrder(o)));
    for (const o of undelivered) if (o.adBookingId) await bookPaidAd(o.adBookingId);
    return undelivered.length > 0 || settled.includes("paid");
  } catch (e) {
    console.error("[orders] catching up Portal payments failed", e instanceof Error ? e.message : e);
    return true; // part of it may have gone through
  }
}

// --- Articles -----------------------------------------------------------------------------------------------------

/** The packages [userId] can choose for a new article now (their plan, and this month's submissions per package). */
export async function packageOptionsFor(userId: string): Promise<PackageOption[]> {
  const plan = await getPlanCode(userId);
  const rows = await prisma.article.findMany({ where: { authorId: userId, submittedAt: { gte: startOfCurrentMonth() } }, select: { publishTier: true } });
  return packageOptions(plan, countByTier(rows.map((r) => ({ publishTier: isPublishTier(r.publishTier) ? r.publishTier : null })), plan), await articleFees());
}

/** True when [article] still has to be paid for before it can go live. */
export async function articleAwaitsPayment(article: { id: string; publishFeeCents: number | null }): Promise<boolean> {
  if (!article.publishFeeCents || article.publishFeeCents <= 0) return false;
  const paid = await prisma.publicationOrder.count({ where: { articleId: article.id, status: "paid" } });
  return paid === 0;
}

/** The author pays for their approved article; paid, it is published (or scheduled, when an editor chose a date). */
export async function startArticlePayment(userId: string, articleId: string, email?: string | null): Promise<PayStart> {
  const a = await prisma.article.findUnique({ where: { id: articleId }, select: { authorId: true, status: true, title: true, publishTier: true, publishFeeCents: true } });
  if (!a || a.authorId !== userId) return { error: "Article not found." };
  if (a.status !== "approved") return { error: "Only an approved article can be paid for." };
  if (!a.publishFeeCents || a.publishFeeCents <= 0) return { error: "This article has nothing to pay." };
  const tier = isPublishTier(a.publishTier) ? TIER_LABEL[a.publishTier] : "Lens";
  const order = await openOrder({ articleId }, () => ({
    userId,
    articleId,
    sku: `article:${a.publishTier ?? "paid"}`,
    description: `Publish "${a.title.slice(0, 120)}" on MYHitch Lens (${tier}, one-time)`,
    amountCents: a.publishFeeCents!,
  }));
  return payOrder(order, { success: "/submit-article/paid", cancel: "/submit-article" }, email);
}

async function publishPaidArticle(articleId: string): Promise<void> {
  const a = await prisma.article.findUnique({ where: { id: articleId }, select: { scheduledAt: true } });
  const later = !!a?.scheduledAt && a.scheduledAt.getTime() > Date.now();
  const claimed = await prisma.article.updateMany({
    where: { id: articleId, status: "approved" },
    data: later ? { status: "scheduled", verified: true } : { status: "published", verified: true, publishedAt: new Date(), scheduledAt: null },
  });
  if (claimed.count === 0 || later) return;
  await announcePublished(articleId).catch((e) => console.error("[orders] announce failed", e instanceof Error ? e.message : e));
  await mintProvenance(articleId).catch((e) => console.error("[orders] provenance failed", e instanceof Error ? e.message : e));
}

// --- Advertisements -----------------------------------------------------------------------------------------------

/** Holds the issue's space for one ad while counting it, so two approvals can't both take the last slot. */
async function withIssueLock<T>(issueMonth: string, format: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lens-ad:${issueMonth}:${format}`}))`;
    return fn(tx);
  });
}

async function spaceIn(tx: Prisma.TransactionClient, issueMonth: string, format: string, except: string): Promise<number> {
  if (!isAdFormat(format)) return 0;
  const rows = await tx.adBooking.findMany({ where: { issueMonth, format, id: { not: except }, status: { in: ["approved", "booked"] } }, select: { status: true, holdUntil: true } });
  return spaceLeft(format, rows, new Date());
}

/** MYHitch approves an ad: its space is held for AD_HOLD_DAYS while the advertiser pays. Refused when the issue is full. */
export async function approveAdBooking(bookingId: string, staffId: string | null): Promise<{ ok: true } | { error: string }> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { issueMonth: true, format: true, status: true } });
  if (!b) return { error: "Booking not found." };
  // The database locks the issue's space, counts and approves in one step (migration last_place_in_one_step).
  const capacity = isAdFormat(b.format) ? AD_CATALOG[b.format].perIssue : 0;
  const [row] = await prisma.$queryRaw<{ result: "approved" | "full" | "not_waiting" }[]>`
    SELECT lens_approve_ad(${bookingId}::text, ${b.issueMonth}::text, ${b.format}::text, ${capacity}::integer, ${AD_HOLD_DAYS}::integer, ${staffId}::text) AS result`;
  if (row.result === "not_waiting") return { error: "This booking isn't waiting for review." };
  if (row.result === "full") {
    return { error: `There's no ${isAdFormat(b.format) ? AD_CATALOG[b.format].label.toLowerCase() : "space"} left in that issue. Ask the advertiser to choose another issue.` };
  }
  return { ok: true };
}

/** The advertiser pays for their approved ad. */
export async function startAdPayment(userId: string, bookingId: string, email?: string | null): Promise<PayStart> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { userId: true, status: true, format: true, issueMonth: true, priceCents: true, brand: true, holdUntil: true } });
  if (!b || b.userId !== userId) return { error: "Booking not found." };
  if (b.status !== "approved") return { error: "Only an approved booking can be paid for." };
  // After the hold runs out the space is back on sale: pay only while some is still free (no overbooking).
  if (!b.holdUntil || b.holdUntil.getTime() <= Date.now()) {
    const free = await withIssueLock(b.issueMonth, b.format, (tx) => spaceIn(tx, b.issueMonth, b.format, bookingId));
    if (free < 1) return { error: "The hold on this space ran out and the issue is now full. Withdraw this booking and book another issue." };
  }
  const label = isAdFormat(b.format) ? AD_CATALOG[b.format].label : "Advertisement";
  const order = await openOrder({ adBookingId: bookingId }, () => ({
    userId,
    adBookingId: bookingId,
    sku: `ad:${b.format}`,
    description: `${label} for ${b.brand.slice(0, 80)}, MYHitch Lens ${b.issueMonth} (one-time)`,
    amountCents: b.priceCents,
  }));
  return payOrder(order, { success: "/advertise/paid", cancel: "/advertise" }, email);
}

/** A paid ad takes its space: at once while its hold lasts, otherwise only if space is still free (else support steps in). */
async function bookPaidAd(bookingId: string): Promise<void> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { issueMonth: true, format: true } });
  if (!b) return;
  const capacity = isAdFormat(b.format) ? AD_CATALOG[b.format].perIssue : 0;
  const [row] = await prisma.$queryRaw<{ result: "booked" | "unallocated" | "unchanged" }[]>`
    SELECT lens_book_paid_ad(${bookingId}::text, ${b.issueMonth}::text, ${b.format}::text, ${capacity}::integer) AS result`;
  if (row.result === "unallocated") {
    console.error("[orders] an ad was paid after its hold ran out and the issue is full; support must offer another issue or a refund", { bookingId });
  }
}

/**
 * Moves an ad that was paid for but has no space ("unallocated") into another issue that still has room, and books it
 * there. The advertiser pays nothing more. Asking again for the issue it is already booked in changes nothing.
 */
export async function reallocateAd(bookingId: string, issueMonth: string): Promise<{ ok: true; moved: boolean; userId: string; brand: string } | { error: string; missing?: true }> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { format: true, userId: true, brand: true } });
  if (!b) return { error: "Booking not found.", missing: true };
  if (!bookableIssues(new Date()).some((i) => i.id === issueMonth)) return { error: "That issue isn't open for booking." };
  return withIssueLock(issueMonth, b.format, async (tx) => {
    const now = await tx.adBooking.findUnique({ where: { id: bookingId }, select: { status: true, issueMonth: true } });
    if (now?.status === "booked" && now.issueMonth === issueMonth) return { ok: true as const, moved: false, userId: b.userId, brand: b.brand };
    if (now?.status !== "unallocated") return { error: "This booking isn't waiting for a new issue." };
    if ((await spaceIn(tx, issueMonth, b.format, bookingId)) < 1) return { error: `The ${issueLabel(issueMonth)} issue has no space left for this placement. Choose another issue.` };
    // claimed by its status, so two moves to different issues can't both book it
    const claimed = await tx.adBooking.updateMany({ where: { id: bookingId, status: "unallocated" }, data: { status: "booked", issueMonth } });
    if (!claimed.count) return { error: "This booking isn't waiting for a new issue." };
    return { ok: true as const, moved: true, userId: b.userId, brand: b.brand };
  });
}
