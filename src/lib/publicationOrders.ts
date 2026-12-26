import "server-only";

import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import { AD_CATALOG, AD_HOLD_DAYS, isAdFormat, spaceLeft } from "@/lib/adCatalog";
import { freePlanSwitchEnabled } from "@/lib/billing";
import { getPlanCode, startOfCurrentMonth } from "@/lib/entitlements";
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
 * Where the money goes: Lens's own Stripe account (STRIPE_SECRET_KEY) in payment mode. The Business Portal, which bills
 * Lens's plans on dev and live, takes no one-time payment to MYHitch yet; until it does (or Lens has a Stripe key), a
 * development deployment pays with the test button (the same switch as "change plan without paying") and anywhere else
 * the payment is refused, so nothing is published unpaid.
 */

export { payPerArticleOn } from "@/lib/publishPackages";

/** True when this deployment can take the payment by card. */
export function cardPaymentsOn(): boolean {
  return !!getBillingStripe();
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
export async function fulfilOrder(orderId: string, by: { provider: "stripe" | "test"; sessionId?: string; paymentId?: string }): Promise<boolean> {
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

// --- Articles -----------------------------------------------------------------------------------------------------

/** The packages [userId] can choose for a new article now (their plan, and this month's submissions per package). */
export async function packageOptionsFor(userId: string): Promise<PackageOption[]> {
  const plan = await getPlanCode(userId);
  const rows = await prisma.article.findMany({ where: { authorId: userId, submittedAt: { gte: startOfCurrentMonth() } }, select: { publishTier: true } });
  return packageOptions(plan, countByTier(rows.map((r) => ({ publishTier: isPublishTier(r.publishTier) ? r.publishTier : null })), plan));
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
export async function approveAdBooking(bookingId: string, staffId: string): Promise<{ ok: true } | { error: string }> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { issueMonth: true, format: true, status: true } });
  if (!b) return { error: "Booking not found." };
  return withIssueLock(b.issueMonth, b.format, async (tx) => {
    const now = await tx.adBooking.findUnique({ where: { id: bookingId }, select: { status: true } });
    if (now?.status !== "submitted") return { error: "This booking isn't waiting for review." };
    if ((await spaceIn(tx, b.issueMonth, b.format, bookingId)) < 1) {
      return { error: `There's no ${isAdFormat(b.format) ? AD_CATALOG[b.format].label.toLowerCase() : "space"} left in that issue. Ask the advertiser to choose another issue.` };
    }
    await tx.adBooking.update({ where: { id: bookingId }, data: { status: "approved", holdUntil: new Date(Date.now() + AD_HOLD_DAYS * 86400_000), reviewedById: staffId, reviewedAt: new Date(), reviewNote: null } });
    return { ok: true as const };
  });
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
  await withIssueLock(b.issueMonth, b.format, async (tx) => {
    const now = await tx.adBooking.findUnique({ where: { id: bookingId }, select: { status: true, holdUntil: true } });
    if (now?.status !== "approved") return;
    const held = !!now.holdUntil && now.holdUntil.getTime() > Date.now();
    const fits = held || (await spaceIn(tx, b.issueMonth, b.format, bookingId)) > 0;
    await tx.adBooking.update({ where: { id: bookingId }, data: { status: fits ? "booked" : "unallocated" } });
    if (!fits) console.error("[orders] an ad was paid after its hold ran out and the issue is full; support must offer another issue or a refund", { bookingId });
  });
}
