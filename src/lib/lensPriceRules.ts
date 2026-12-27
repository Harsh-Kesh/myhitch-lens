/**
 * Lens's own plan prices (Creator, Professional, Business), from Lens's database (NexBoard plan 13zz40, platform data
 * standard "Plans, prices and fees"). Pure: no database, so the tests run it directly; lensPrices.ts loads the rows.
 *
 * A price NexBoard changes is a LensPlanPrice row. The newest applied row of an item is what new customers are offered;
 * a customer billed under an older price keeps it until they move. With no row, the price is the one in plans.ts.
 *
 * Where the price is charged:
 *  - through the Business Portal (SUBSCRIPTIONS_VIA_PORTAL=true): Lens sends only a plan_key and the Portal's
 *    billing_plans table maps it to a Stripe Price in the Portal's Stripe account. A new price is a new plan_key
 *    (`<plan>_<interval>_<8 hex>`), registered in the Portal; the old key stays for the customers who keep it.
 *  - on Lens's own Stripe account: a new price is a new Stripe Price on the same product, which Lens creates. The old
 *    one keeps its lookup key (`lens_<plan>_<interval>`) and keeps billing the subscriptions already on it.
 */
import { createHash } from "node:crypto";

import { ITEM_FIELDS, type Refusal, type StandardChange } from "@/lib/academicPlanRules";
import { AD_CATALOG, type AdFormat } from "@/lib/adCatalog";
import { PLANS, type BillingInterval, type PlanCode } from "@/lib/plans";
import { ARTICLE_FEE_CENTS } from "@/lib/publishPackages";

export type PaidPlan = Exclude<PlanCode, "free">;
export const PAID_PLANS = ["creator", "professional", "business"] as const;
const INTERVALS = ["month", "year"] as const;

/** The plans_v1 item of a Lens plan on an interval. */
export const planItem = (plan: PlanCode, interval: BillingInterval | null) => (plan === "free" ? "lens:free" : interval === "year" ? `lens:${plan}_year` : `lens:${plan}`);

/** The plan and interval of a Lens plan item whose price NexBoard can change; null for anything else. */
export function itemPlan(itemId: string): { plan: PaidPlan; interval: BillingInterval } | null {
  for (const plan of PAID_PLANS) for (const interval of INTERVALS) if (planItem(plan, interval) === itemId) return { plan, interval };
  return null;
}

// --- One-time items: publishing one article in a paid package, and one advertisement ------------------------------
// The plans_v1 item id is the order's SKU (PublicationOrder.sku), so NexBoard's revenue and price list use one id.

export const articleItem = (tier: "creator" | "professional") => `article:${tier}`;
export const adItem = (format: AdFormat) => `ad:${format}`;

/** Every one-time item, with its price until NexBoard changes it. */
export const ONE_TIME_DEFAULTS: ReadonlyMap<string, number> = new Map([
  [articleItem("creator"), ARTICLE_FEE_CENTS.creator],
  [articleItem("professional"), ARTICLE_FEE_CENTS.professional],
  ...Object.values(AD_CATALOG).map((a) => [adItem(a.format), a.cents] as const),
]);
export const isOneTimeItem = (itemId: string) => ONE_TIME_DEFAULTS.has(itemId);
/** Items whose price NexBoard can change by itself. */
export const priceChangeable = (itemId: string) => itemPlan(itemId) !== null || isOneTimeItem(itemId);
/** The Portal refuses a single Lens charge above this (payment_apps.platform_charge_max_cents). */
export const MAX_ONE_TIME_CENTS = 25_000;

export const defaultCents = (plan: PaidPlan, interval: BillingInterval) => (interval === "year" ? PLANS[plan].yearlyCents : PLANS[plan].monthlyCents) ?? 0;
/** The plan_key a plan is billed under in the Portal before NexBoard changes its price. */
export const defaultPlanKey = (plan: PaidPlan, interval: BillingInterval) => `${plan}_${interval}`;
/** Lens's own Stripe: the lookup key of a plan's original price. */
export const lookupKey = (plan: PaidPlan, interval: BillingInterval) => `lens_${plan}_${interval}`;

/** The plan_key a changed price is billed under in the Portal. */
export const changedPlanKey = (plan: PaidPlan, interval: BillingInterval, changeId: string) =>
  `${plan}_${interval}_${createHash("sha256").update(changeId).digest("hex").slice(0, 8)}`;

export type PriceRow = { changeId: string; itemId: string; amountCents: number; portalPlanKey: string | null; stripePriceId: string | null; appliedAt: Date | null };
export type Offer = { amountCents: number; portalPlanKey: string; stripePriceId: string | null };
/** Which price a customer is billed under: their plan_key (Portal) or Stripe Price (Lens's own Stripe). */
export type PriceRef = { portalPlanKey?: string | null; stripePriceId?: string | null };

export interface Prices {
  /** What a new customer is offered now. */
  offer(plan: PaidPlan, interval: BillingInterval): Offer;
  /** What a customer billed under [ref] pays; null ref (a plan switched on without payment): the price offered now. */
  amountFor(plan: PaidPlan, interval: BillingInterval, ref: PriceRef | null): number;
  /** What a new submission or booking pays for a one-time item (articleItem, adItem). */
  oneTime(itemId: string): number;
  /** Every plan_key Lens bills under in the Portal. */
  planKeys: string[];
  /** When the newest price took effect, by item; absent while an item has its plans.ts price. */
  since: Map<string, Date>;
}

export function pricesFrom(rows: PriceRow[]): Prices {
  const applied = rows.filter((r) => r.appliedAt && priceChangeable(r.itemId)).sort((a, b) => a.appliedAt!.getTime() - b.appliedAt!.getTime());
  const latest = new Map<string, PriceRow>();
  const latestKey = new Map<string, string>();
  const latestPrice = new Map<string, string>();
  for (const r of applied) {
    latest.set(r.itemId, r);
    // ponytail: a price set in one billing mode is offered in the other at its amount only once set there too
    if (r.portalPlanKey) latestKey.set(r.itemId, r.portalPlanKey);
    if (r.stripePriceId) latestPrice.set(r.itemId, r.stripePriceId);
  }
  const byKey = new Map(applied.flatMap((r) => (r.portalPlanKey ? [[r.portalPlanKey, r] as const] : [])));
  const byPrice = new Map(applied.flatMap((r) => (r.stripePriceId ? [[r.stripePriceId, r] as const] : [])));
  const offer = (plan: PaidPlan, interval: BillingInterval): Offer => {
    const item = planItem(plan, interval);
    return { amountCents: latest.get(item)?.amountCents ?? defaultCents(plan, interval), portalPlanKey: latestKey.get(item) ?? defaultPlanKey(plan, interval), stripePriceId: latestPrice.get(item) ?? null };
  };
  return {
    offer,
    amountFor(plan, interval, ref) {
      if (!ref) return offer(plan, interval).amountCents;
      const own = [ref.portalPlanKey && byKey.get(ref.portalPlanKey), ref.stripePriceId && byPrice.get(ref.stripePriceId)].find((r) => r && r.itemId === planItem(plan, interval));
      // billed under neither a changed plan_key nor a Stripe Price Lens created: the original price
      return own ? own.amountCents : defaultCents(plan, interval);
    },
    oneTime: (itemId) => latest.get(itemId)?.amountCents ?? ONE_TIME_DEFAULTS.get(itemId) ?? 0,
    planKeys: [...new Set([...PAID_PLANS.flatMap((p) => INTERVALS.map((i) => defaultPlanKey(p, i))), ...byKey.keys()])],
    since: new Map([...latest].map(([item, r]) => [item, r.appliedAt!])),
  };
}

/** The new price an approved change sets on a Lens plan item, or why it is refused (plan_change_v1 refusal codes). */
export function lensPriceUpdate(c: Pick<StandardChange, "action" | "changes"> & { itemId?: string }): { ok: true; amountCents: number } | { ok: false; refusal: Refusal } {
  const no = (code: Refusal["code"], reason: string) => ({ ok: false as const, refusal: { code, reason } });
  if (c.action !== "update") return no("needs_development", "Adding or retiring a Lens plan needs development work.");
  for (const field of Object.keys(c.changes)) {
    if (field === "amountCents") continue;
    const known = ITEM_FIELDS.includes(field) || field.startsWith("limits.");
    return no(known ? "not_switchable" : "unknown_field", known ? `Lens can change only the price of its plans by itself; ${field} needs development work.` : `${field} is not a plans_v1 field.`);
  }
  const v = c.changes.amountCents;
  if (!(Number.isInteger(v) && (v as number) >= 100 && (v as number) <= 100_000_000)) return no("invalid_value", "amountCents must be a whole number from 100 to 100000000.");
  if (c.itemId && isOneTimeItem(c.itemId) && (v as number) > MAX_ONE_TIME_CENTS) return no("invalid_value", `amountCents can be at most ${MAX_ONE_TIME_CENTS}: the business login refuses a larger one-time charge for Lens.`);
  return { ok: true, amountCents: v as number };
}

const aud = (c: number) => `A$${(c / 100).toFixed(2)}`;

/** What a person does in the Portal before a changed price can be offered there. */
export function portalSteps(plan: PaidPlan, interval: BillingInterval, amountCents: number, fromKey: string, newKey: string): string[] {
  return [
    `In the Business Portal's Stripe account, open the product that billing_plans plan_key '${fromKey}' (app 'lens') bills its "base" item with, and add a recurring price of ${aud(amountCents)} AUD per ${interval} with the same tax behaviour as the current price. Do not archive the current price: customers who keep it are still billed with it.`,
    `In the Business Portal's database (Supabase SQL editor), register it under plan_key '${newKey}', keeping every other item (such as the Business "seat"): insert into billing_plans (app_id, plan_key, name, items) select app_id, '${newKey}', name, (select jsonb_agg(case when i->>'key' = 'base' then jsonb_set(i, '{price_id}', to_jsonb('<the new price id>'::text)) else i end) from jsonb_array_elements(items) i) from billing_plans where app_id = 'lens' and plan_key = '${fromKey}';`,
    `Nothing to do in Lens: it checks the Portal every few minutes and offers ${aud(amountCents)} for Lens ${PLANS[plan].name.replace(/^Lens /, "")} (${interval === "year" ? "yearly" : "monthly"}) as soon as plan_key '${newKey}' is there.`,
  ];
}

// --- Lens's own Stripe: a new Stripe Price ----------------------------------------------------------------------

type PriceLike = { id: string; product: string | { id: string }; currency: string; tax_behavior?: string | null };
/** The part of the Stripe client a price change uses (a fake one in the tests). */
export interface StripePrices {
  prices: {
    retrieve(id: string): Promise<PriceLike>;
    list(params: { lookup_keys: string[]; limit: number }): Promise<{ data: PriceLike[] }>;
    create(params: Record<string, unknown>, options: { idempotencyKey: string }): Promise<{ id: string }>;
  };
}

/**
 * Creates the Stripe Price for a changed amount on the product of the price offered now, and returns its id. Once per
 * change: the change id is Stripe's idempotency key, so a retry gets the same price. The price carries the plan in its
 * metadata (lens_plan, lens_interval), which is how Lens knows a subscription on it.
 */
export async function newStripePrice(stripe: StripePrices, plan: PaidPlan, interval: BillingInterval, amountCents: number, changeId: string, offeredPriceId: string | null): Promise<string> {
  const current = offeredPriceId ? await stripe.prices.retrieve(offeredPriceId) : (await stripe.prices.list({ lookup_keys: [lookupKey(plan, interval)], limit: 1 })).data[0];
  if (!current) throw new Error(`Lens's Stripe account has no price ${lookupKey(plan, interval)} to copy.`);
  const created = await stripe.prices.create(
    {
      product: typeof current.product === "string" ? current.product : current.product.id,
      currency: current.currency,
      unit_amount: amountCents,
      recurring: { interval },
      ...(current.tax_behavior ? { tax_behavior: current.tax_behavior } : {}),
      nickname: `${PLANS[plan].name} (${interval}ly) from NexBoard change ${changeId}`.slice(0, 250),
      metadata: { lens_plan: plan, lens_interval: interval, nexboard_change: changeId },
    },
    { idempotencyKey: `lens-price-${changeId}` },
  );
  return created.id;
}

/** The lookup key a Stripe price stands for: its own, or the one its metadata names (a price NexBoard changed). */
export function priceKey(price: { lookup_key?: string | null; metadata?: Record<string, string> | null }): string | null {
  if (price.lookup_key) return price.lookup_key;
  const m = price.metadata;
  return m?.lens_plan && m?.lens_interval ? `lens_${m.lens_plan}_${m.lens_interval}` : null;
}
