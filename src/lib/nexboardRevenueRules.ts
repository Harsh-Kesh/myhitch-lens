/**
 * Lens's money for MYHitch NexBoard's commercial ledger (contracts transactions_v1, subscriptions_v1,
 * subscription_events_v1; platform data standard, "Revenue: transactions and subscriptions"). Pure: no database, so
 * the tests run these directly. nexboardRevenue.ts loads the rows.
 *
 * Every amount is AUD cents and positive; `kind` says which way the money went. On every row
 * grossCents = feeCents + taxCents + thirdPartyCents. processingCents is Stripe's fee where the billing webhook read it
 * (paid plan and academic invoices; null when Stripe's figure could not be read, 0 on a refund: Stripe keeps its fee and
 * charges none for refunding), and tax only where Stripe reported it on a subscription invoice (0 elsewhere). Ids are Lens's own ids with a prefix,
 * never a Stripe id, a name or an email.
 */
import { defaultCents, planItem, type PriceRef, type Prices } from "@/lib/lensPriceRules";
import { EXTRA_SEAT_MONTHLY_CENTS, EXTRA_SEAT_YEARLY_CENTS, type PlanCode } from "@/lib/plans";

export { planItem };

export type Tx = {
  id: string;
  kind: "sale" | "refund" | "adjustment" | "chargeback";
  originalId: string | null;
  occurredAt: string;
  recordedAt: string;
  country: string;
  currency: string;
  soldVia: "stripe" | "app_store" | "google_play" | "wallet";
  grossCents: number;
  feeCents: number;
  taxCents: number;
  thirdPartyCents: number;
  processingCents: number | null;
  processingPaidBy: "myhitch" | "third_party";
  itemId: string | null;
  amountCents: number | null;
  rateBp: number | null;
  subscriptionId: string | null;
  objectType: string | null;
  objectId: string | null;
};

const COUNTRY = "AU";
const iso = (d: Date) => d.toISOString();
const cents = (dollars: number | string) => Math.round(Number(dollars) * 100);
const base = { kind: "sale" as const, originalId: null, country: COUNTRY, soldVia: "stripe" as const, processingCents: 0, processingPaidBy: "myhitch" as const };

/**
 * What a plan charges each period, with the Business extra seats. The plan's own price comes from [prices] for a
 * customer billed under [ref] (lensPriceRules.ts); without prices, the price in plans.ts.
 */
export function planCents(plan: PlanCode, interval: "month" | "year" | null, extraSeats = 0, prices?: Prices, ref: PriceRef | null = null): number {
  if (plan === "free") return 0;
  const i = interval ?? "month";
  const price = prices ? prices.amountFor(plan, i, ref) : defaultCents(plan, i);
  return price + (plan === "business" ? Math.max(0, extraSeats) * (interval === "year" ? EXTRA_SEAT_YEARLY_CENTS : EXTRA_SEAT_MONTHLY_CENTS) : 0);
}

export type LedgerIn = { id: string; type: string; gross: number | string; feeApplied: number | string; currency: string; articleId: string | null; createdAt: Date };

/** Exchange Hub sponsorships and ownership sales (RevenueLedger): MYHitch's commission, the rest is the author's. */
export function ledgerRows(rows: LedgerIn[]): Tx[] {
  return rows.flatMap((r) => {
    const gross = cents(r.gross);
    if (gross <= 0) return [];
    const fee = Math.min(gross, Math.max(0, cents(r.feeApplied)));
    return [{
      ...base, id: `ledger:${r.id}`, occurredAt: iso(r.createdAt), recordedAt: iso(r.createdAt), currency: r.currency.toUpperCase(),
      grossCents: gross, feeCents: fee, taxCents: 0, thirdPartyCents: gross - fee,
      itemId: r.type === "sponsorship" ? "lens:sponsorship_commission" : null, amountCents: null, rateBp: Math.round((fee / gross) * 10_000),
      subscriptionId: null, objectType: "article", objectId: r.articleId,
    }];
  });
}

export type InvoiceIn = { id: string; amountCents: number; currency: string; paidAt: Date | null; updatedAt: Date; institutionId: string; plan: string; processingCents?: number | null };

/** Paid Lens Academic invoices: the whole amount is MYHitch's (the plan's price). */
export function invoiceRows(rows: InvoiceIn[]): Tx[] {
  return rows.flatMap((r) =>
    r.paidAt && r.amountCents > 0
      ? [{
          ...base, id: `invoice:${r.id}`, occurredAt: iso(r.paidAt), recordedAt: iso(r.updatedAt), currency: r.currency.toUpperCase(),
          grossCents: r.amountCents, feeCents: r.amountCents, taxCents: 0, thirdPartyCents: 0, processingCents: r.processingCents ?? null,
          itemId: `academic:${r.plan}`, amountCents: r.amountCents, rateBp: null, subscriptionId: null, objectType: "institution", objectId: r.institutionId,
        }]
      : [],
  );
}

export type PaymentIn = { id: string; subscriptionId: string; plan: PlanCode; interval: "month" | "year" | null; grossCents: number; taxCents: number; currency: string; paidAt: Date; recordedAt: Date; processingCents?: number | null };

/** Paid Lens plan invoices (SubscriptionPayment, from the billing webhook): MYHitch keeps the price, Stripe's tax kept apart. */
export function paymentRows(rows: PaymentIn[]): Tx[] {
  return rows.flatMap((r) => {
    if (r.grossCents <= 0) return [];
    const tax = Math.min(r.grossCents, Math.max(0, r.taxCents));
    return [{
      ...base, id: `subscription-payment:${r.id}`, occurredAt: iso(r.paidAt), recordedAt: iso(r.recordedAt), currency: r.currency.toUpperCase(),
      grossCents: r.grossCents, feeCents: r.grossCents - tax, taxCents: tax, thirdPartyCents: 0, processingCents: r.processingCents ?? null,
      itemId: planItem(r.plan, r.interval), amountCents: r.grossCents, rateBp: null, subscriptionId: r.subscriptionId, objectType: "subscription", objectId: r.subscriptionId,
    }];
  });
}

export type OrderIn = { id: string; sku: string; amountCents: number; currency: string; provider: string | null; articleId: string | null; adBookingId: string | null; paidAt: Date | null };

/**
 * One-time payments (PublicationOrder): publishing an article in a paid package, and advertisements. All of it is
 * MYHitch's. An order marked paid with the development test button took no money, so it is never a sale.
 */
export function orderRows(rows: OrderIn[]): Tx[] {
  return rows.flatMap((r) =>
    r.paidAt && r.amountCents > 0 && r.provider !== "test"
      ? [{
          ...base, id: `order:${r.id}`, occurredAt: iso(r.paidAt), recordedAt: iso(r.paidAt), currency: r.currency.toUpperCase(),
          // Stripe's fee is taken in the Portal's account, which does not report it to Lens
          grossCents: r.amountCents, feeCents: r.amountCents, taxCents: 0, thirdPartyCents: 0, processingCents: null,
          itemId: r.sku, amountCents: r.amountCents, rateBp: null, subscriptionId: null,
          objectType: r.sku.startsWith("ad:") ? "ad_booking" : "article", objectId: r.sku.startsWith("ad:") ? r.adBookingId : r.articleId,
        }]
      : [],
  );
}

export type RefundIn = { id: string; originalId: string; amountCents: number; currency: string; refundedAt: Date; recordedAt: Date };

/**
 * Refunds (PaymentRefund): a refund row per refund, with the id of the sale it gives money back on. A part refund is
 * the part; tax and the third party's share are refunded in proportion, the rest is MYHitch's fee given back.
 */
export function refundRows(refunds: RefundIn[], sales: Tx[]): Tx[] {
  const byId = new Map(sales.map((s) => [s.id, s]));
  return refunds.flatMap((r) => {
    const sale = byId.get(r.originalId);
    if (!sale || r.amountCents <= 0) return [];
    const gross = Math.min(r.amountCents, sale.grossCents);
    const share = (c: number) => Math.round((c * gross) / sale.grossCents);
    const [tax, third] = [share(sale.taxCents), share(sale.thirdPartyCents)];
    return [{
      ...sale, id: `refund:${r.id}`, kind: "refund" as const, originalId: sale.id, occurredAt: iso(r.refundedAt), recordedAt: iso(r.recordedAt), currency: r.currency.toUpperCase(),
      grossCents: gross, feeCents: gross - tax - third, taxCents: tax, thirdPartyCents: third, processingCents: 0,
    }];
  });
}

export type SubscriptionRow = {
  id: string;
  accountId: string;
  itemId: string;
  status: "trialing" | "active" | "past_due" | "cancelling" | "ended";
  amountCents: number;
  currency: string;
  interval: "month" | "year";
  startedAt: string;
  currentPeriodEnd: string | null;
  endedAt: string | null;
  country: string;
  soldVia: "stripe";
};

export type EventIn = { id: string; subscriptionId: string; event: string; plan: PlanCode; previousPlan: PlanCode | null; interval: "month" | "year" | null; extraSeats: number; occurredAt: Date; recordedAt: Date };
export type SubIn = { id: string; userId: string; plan: PlanCode; interval: "month" | "year" | null; status: string; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean; extraSeats: number; updatedAt: Date; stripeSubscriptionId?: string | null; stripePriceId?: string | null; portalPlanKey?: string | null };

/** Which price a subscription is billed under; null for a plan switched on without payment. */
export const refOf = (s: SubIn): PriceRef | null => (s.stripeSubscriptionId ? { portalPlanKey: s.portalPlanKey ?? null, stripePriceId: s.stripePriceId ?? null } : null);

/**
 * The current state of every Lens plan subscription that was ever paid (Subscription, one row per account). An ended
 * one has gone back to Free on its row, so its plan is read from its history. One that never got past checkout is left out.
 */
export function subscriptionRows(subs: SubIn[], events: EventIn[], prices?: Prices): SubscriptionRow[] {
  const byId = new Map<string, EventIn[]>();
  for (const e of [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) byId.set(e.subscriptionId, [...(byId.get(e.subscriptionId) ?? []), e]);
  const out: SubscriptionRow[] = [];
  for (const s of subs) {
    const history = byId.get(s.id) ?? [];
    const lastPaid = [...history].reverse().find((e) => e.plan !== "free");
    const plan = s.plan !== "free" ? s.plan : lastPaid?.plan;
    if (!plan || (s.status === "incomplete" && s.plan === "free")) continue;
    const ended = s.status === "canceled" || s.plan === "free";
    const status: SubscriptionRow["status"] = ended ? "ended" : s.status === "past_due" ? "past_due" : s.status !== "active" ? "ended" : s.cancelAtPeriodEnd ? "cancelling" : "active";
    const interval = s.interval ?? lastPaid?.interval ?? "month";
    const started = [...history].reverse().find((e) => e.event === "started");
    const end = [...history].reverse().find((e) => e.event === "ended");
    out.push({
      id: s.id, accountId: s.userId, itemId: planItem(plan, interval), status, amountCents: planCents(plan, interval, ended ? (lastPaid?.extraSeats ?? 0) : s.extraSeats, prices, refOf(s)), currency: "AUD", interval,
      startedAt: iso(started?.occurredAt ?? s.updatedAt), currentPeriodEnd: s.currentPeriodEnd ? iso(s.currentPeriodEnd) : null,
      endedAt: status === "ended" ? iso(end?.occurredAt ?? s.updatedAt) : null, country: COUNTRY, soldVia: "stripe",
    });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The history the database trigger wrote (SubscriptionEvent), in subscription_events_v1. */
export function eventRows(events: EventIn[], prices?: Prices, subs: SubIn[] = []) {
  // ponytail: an event is priced with the price its subscription is billed under now (events do not record the price)
  const refs = new Map(subs.map((s) => [s.id, refOf(s)]));
  return events.map((e) => ({
    id: e.id,
    subscriptionId: e.subscriptionId,
    event: e.event,
    itemId: planItem(e.plan, e.interval),
    previousItemId: e.previousPlan ? planItem(e.previousPlan, e.interval) : null,
    amountCents: planCents(e.plan, e.interval, e.extraSeats, prices, refs.get(e.subscriptionId) ?? null),
    currency: "AUD",
    occurredAt: iso(e.occurredAt),
    recordedAt: iso(e.recordedAt),
  }));
}

/** Oldest first by recordedAt, then id; only rows recorded at or after `since`. */
export function sinceSorted<T extends { id: string; recordedAt: string }>(rows: T[], since: string | null): T[] {
  const t = since ? Date.parse(since) : null;
  return rows
    .filter((r) => t === null || Date.parse(r.recordedAt) >= t)
    .sort((a, b) => (a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** since, limit (default 100, at most 500) and offset, or the sentence for a 400. */
export function parsePaging(p: URLSearchParams, withSince: boolean): { ok: true; value: { since: string | null; limit: number; offset: number } } | { ok: false; error: string } {
  const since = withSince ? p.get("since") : null;
  if (since !== null && (!/^\d{4}-\d{2}-\d{2}T/.test(since) || Number.isNaN(Date.parse(since)))) return { ok: false, error: "since must be an ISO time." };
  const num = (k: string, d: number) => (p.get(k) === null ? d : /^\d{1,9}$/.test(p.get(k)!) ? Number(p.get(k)) : NaN);
  const limit = num("limit", 100);
  const offset = num("offset", 0);
  if (!(limit >= 1 && limit <= 500)) return { ok: false, error: "limit must be a whole number from 1 to 500." };
  if (!(offset >= 0)) return { ok: false, error: "offset must be a whole number, 0 or more." };
  return { ok: true, value: { since: since ? new Date(since).toISOString() : null, limit, offset } };
}
