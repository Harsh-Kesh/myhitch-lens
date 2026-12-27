import "server-only";

import { createHash } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { INSTITUTION_PLANS, type InstitutionPlanName, type PlanLimits } from "@/lib/institutionRules";
import {
  ACADEMIC_ITEM_PREFIX,
  ACADEMIC_SWITCHABLE,
  chargeText,
  defaultRow,
  featureLines,
  limitsOf,
  standardUpdate,
  type AcademicPlanRow,
  type PlanChange,
  type Refusal,
  type StandardChange,
} from "@/lib/academicPlanRules";
import { PLANS, PLAN_CODES, EXTRA_SEAT_MONTHLY_CENTS, EXTRA_SEAT_YEARLY_CENTS } from "@/lib/plans";
import { perArticleText, planFeatureList, PRICING_TEXT } from "@/lib/pricingFeatures";
import { payPerArticleOn, soldPerArticle, TIER_LABEL } from "@/lib/publishPackages";
import { PLATFORM_FEES } from "@/lib/platformConfig";
import { getBillingStripe } from "@/lib/stripe";
import { subscriptionsViaPortal } from "@/lib/portalPayments";
import { AD_CATALOG } from "@/lib/adCatalog";
import { adItem, articleItem, lookupKey, priceChangeable, type Prices } from "@/lib/lensPriceRules";
import { lensChangeById, lensPrices, storeLensPriceChange } from "@/lib/lensPrices";
import { emailConfigured } from "@/lib/email/resend";

/**
 * Lens Academic plans from the database (NexBoard plan 13zz18). NexBoard's Commercial section changes them; every
 * place that used PLAN_LIMITS reads planLimits() instead. A plan without a row uses the defaults in institutionRules.ts.
 */

// ponytail: a 30-second in-process cache; a change applied on another replica shows here within 30 seconds.
let cached: { at: number; rows: Record<InstitutionPlanName, AcademicPlanRow> } | null = null;
const TTL_MS = 30_000;

export async function academicPlanRows(): Promise<Record<InstitutionPlanName, AcademicPlanRow>> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.rows;
  await applyDueChanges().catch((e) => console.error("[plans] scheduled changes could not be applied", e));
  const stored = await prisma.academicPlanSetting.findMany().catch(() => []);
  const rows = Object.fromEntries(INSTITUTION_PLANS.map((p) => [p, defaultRow(p)])) as Record<InstitutionPlanName, AcademicPlanRow>;
  for (const s of stored) {
    rows[s.plan] = {
      plan: s.plan,
      label: s.label,
      summary: s.summary,
      basis: s.basis === "period" || s.basis === "quote" ? s.basis : "free",
      amountCents: s.amountCents,
      currency: s.currency,
      months: s.months,
      members: s.members,
      departments: s.departments,
      submissionsPerMonth: s.submissionsPerMonth,
      scansPerMonth: s.scansPerMonth,
      analyticsExport: s.analyticsExport,
      profilePage: s.profilePage,
      support: s.support === "tickets" || s.support === "account_manager" ? s.support : "help_centre",
      retired: s.retired,
    };
  }
  cached = { at: Date.now(), rows };
  return rows;
}

/** Each plan's limits, as PLAN_LIMITS gave them. */
export async function planLimits(): Promise<Record<InstitutionPlanName, PlanLimits>> {
  const rows = await academicPlanRows();
  return Object.fromEntries(INSTITUTION_PLANS.map((p) => [p, limitsOf(rows[p])])) as Record<InstitutionPlanName, PlanLimits>;
}

/** The older catalogue version: how many changes NexBoard has applied. It only goes up. */
const appliedCount = () => prisma.academicPlanChange.count({ where: { appliedAt: { not: null } } });


// --- Stripe (Lens's own account): live prices by lookup key ----------------------------------------------------

type StripePrice = { priceId: string; productId: string; amountCents: number | null; active: boolean };

/**
 * Lens's Stripe prices, read live, by lookup key and by the ids of prices Lens created for a NexBoard change; null when
 * Lens can't read them (no key, or plans billed through the Portal).
 */
async function stripePrices(keys: string[], ids: string[]): Promise<Map<string, StripePrice> | null> {
  const stripe = getBillingStripe();
  if (!stripe || subscriptionsViaPortal()) return null;
  const opts = { timeout: 5000, maxNetworkRetries: 0 };
  try {
    const [list, created] = await Promise.all([stripe.prices.list({ lookup_keys: keys, limit: 100 }, opts), Promise.all(ids.map((id) => stripe.prices.retrieve(id, {}, opts)))]);
    const view = (p: { id: string; product: string | { id: string }; unit_amount: number | null; active: boolean }) => ({ priceId: p.id, productId: typeof p.product === "string" ? p.product : p.product.id, amountCents: p.unit_amount, active: p.active });
    return new Map([...list.data.flatMap((p) => (p.lookup_key ? [[p.lookup_key, view(p)] as const] : [])), ...created.map((p) => [p.id, view(p)] as const)]);
  } catch (e) {
    console.error("[plans] Stripe prices could not be read", e instanceof Error ? e.message : e);
    return null;
  }
}

type PromoCode = {
  code: string;
  description: string | null;
  appliesTo: string[];
  percentOffBp: number | null;
  amountOffCents: number | null;
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  active: boolean;
};

/** Lens's active Stripe promotion codes (checkout allows them). Every Lens plan item when the coupon is not limited to products. */
async function stripePromoCodes(productItems: Map<string, string[]>, allPlanIds: string[]): Promise<PromoCode[] | null> {
  const stripe = getBillingStripe();
  if (!stripe || subscriptionsViaPortal()) return null;
  try {
    const list = await stripe.promotionCodes.list({ active: true, limit: 100 }, { timeout: 5000, maxNetworkRetries: 0 });
    return list.data.map((raw) => {
      // The coupon sits at `coupon` on older API versions and under `promotion.coupon` on newer ones.
      const p = raw as unknown as {
        code: string; active: boolean; created: number; expires_at: number | null; max_redemptions: number | null;
        coupon?: Coupon | string | null; promotion?: { coupon?: Coupon | string | null } | null;
      };
      const coupon = [p.coupon, p.promotion?.coupon].find((c): c is Coupon => !!c && typeof c === "object") ?? null;
      const products = coupon?.applies_to?.products ?? [];
      return {
        code: p.code,
        description: coupon?.name ?? null,
        appliesTo: products.length ? products.flatMap((id) => productItems.get(id) ?? []) : allPlanIds,
        percentOffBp: coupon?.percent_off != null ? Math.round(coupon.percent_off * 100) : null,
        amountOffCents: coupon?.amount_off ?? null,
        validFrom: new Date(p.created * 1000).toISOString(),
        validUntil: p.expires_at ? new Date(p.expires_at * 1000).toISOString() : null,
        maxRedemptions: p.max_redemptions ?? coupon?.max_redemptions ?? null,
        active: p.active,
      };
    });
  } catch (e) {
    console.error("[plans] Stripe promotion codes could not be read", e instanceof Error ? e.message : e);
    return null;
  }
}
type Coupon = { name?: string | null; percent_off?: number | null; amount_off?: number | null; max_redemptions?: number | null; applies_to?: { products?: string[] } | null };

// --- GET /api/nexboard/plans -------------------------------------------------------------------------------------

const BASE = { country: "AU", rateBp: null, unit: null, minCents: null, maxCents: null, tax: "gst_included", trialDays: 0, termsUrl: null, storeProductIds: [] as string[] };

/** A Lens plan, add-on or commission in plans_v1, with the older fields NexBoard's first Lens reader uses. */
function lensItem(id: string, kind: string, name: string, f: { basis: string; description?: string; interval: "month" | "year" | null; amountCents: number | null; rateBp?: number; unit?: string; features?: string[]; limits?: Record<string, unknown>; lookupKey?: string; priceId?: string | null; effectiveFrom?: string | null; yearlyCents?: number | null; charge: string; status?: "active" | "legacy" }) {
  const changeable = priceChangeable(id);
  return {
    ...BASE,
    id,
    kind,
    name,
    description: f.description ?? null,
    currency: "AUD",
    basis: f.basis,
    interval: f.interval,
    amountCents: f.amountCents,
    rateBp: f.rateBp ?? null,
    unit: f.unit ?? null,
    features: f.features ?? [],
    limits: f.limits ?? {},
    effectiveFrom: f.effectiveFrom ?? null,
    status: f.status ?? "active",
    soldVia: f.basis === "free" ? [] : ["stripe"],
    stripe: null as null | (StripePrice & { matches: boolean }),
    // how the live Stripe price is found: the price Lens created for a NexBoard change, else the lookup key
    lookupKey: f.priceId ?? f.lookupKey,
    // older fields (NexBoard plan 13zz18 reader)
    group: "lens",
    charge: f.charge,
    ...(f.yearlyCents !== undefined ? { yearlyCents: f.yearlyCents } : {}),
    gstIncluded: null,
    retired: false,
    stripePriceId: null as string | null,
    changeable,
    ...(changeable ? {} : { notChangeableBecause: "Lens's extra seat and commission are set in Lens's code; changing one needs development work." }),
  };
}

const aud = (c: number) => `A$${(c / 100).toFixed(2)}`;

/**
 * Lens's own plans (prices from the database: lensPrices.ts), the Business extra seat and the Exchange Hub commission
 * (src/lib/plans.ts and platformConfig.ts).
 */
function lensItems(prices: Prices) {
  const items: ReturnType<typeof lensItem>[] = [];
  const since = (item: string) => prices.since.get(item)?.toISOString() ?? null;
  for (const code of PLAN_CODES) {
    const p = PLANS[code];
    const e = p.entitlements;
    const limits = { monthlySubmissions: e.monthlySubmissions, exchangeListings: e.exchangeListings, maxPagesPerArticle: e.maxPagesPerArticle, includedSeats: e.includedSeats };
    // the same description and features the public pricing page shows (yearly items too)
    const common = { description: PRICING_TEXT[code].desc, features: planFeatureList(code), limits };
    if (code === "free") {
      items.push(lensItem(`lens:${code}`, "plan", p.name, { ...common, basis: "free", interval: null, amountCents: null, yearlyCents: null, charge: "Free" }));
      continue;
    }
    const [month, year] = [prices.offer(code, "month"), prices.offer(code, "year")];
    // sold per article now: kept only for the people who already pay for it
    const status = soldPerArticle(code) ? ("legacy" as const) : ("active" as const);
    const charge = `${aud(month.amountCents)} a month or ${aud(year.amountCents)} a year`;
    items.push(lensItem(`lens:${code}`, "plan", p.name, { ...common, basis: "period", interval: "month", amountCents: month.amountCents, yearlyCents: year.amountCents, lookupKey: lookupKey(code, "month"), priceId: month.stripePriceId, effectiveFrom: since(`lens:${code}`), charge, status }));
    items.push(lensItem(`lens:${code}_year`, "plan", `${p.name} (yearly)`, { ...common, basis: "period", interval: "year", amountCents: year.amountCents, lookupKey: lookupKey(code, "year"), priceId: year.stripePriceId, effectiveFrom: since(`lens:${code}_year`), charge: `${aud(year.amountCents)} a year`, status }));
  }
  items.push(lensItem("lens:extra_seat", "add_on", "Extra team seat (Lens Business)", { basis: "period", interval: "month", amountCents: EXTRA_SEAT_MONTHLY_CENTS, unit: "user", lookupKey: "lens_business_extra_seat_month", charge: `${aud(EXTRA_SEAT_MONTHLY_CENTS)} a month` }));
  items.push(lensItem("lens:extra_seat_year", "add_on", "Extra team seat (Lens Business, yearly)", { basis: "period", interval: "year", amountCents: EXTRA_SEAT_YEARLY_CENTS, unit: "user", lookupKey: "lens_business_extra_seat_year", charge: `${aud(EXTRA_SEAT_YEARLY_CENTS)} a year` }));
  const bp = Math.round(PLATFORM_FEES.sponsorship * 10_000);
  items.push(lensItem("lens:sponsorship_commission", "commission", "Exchange Hub sponsorship commission", { basis: "percent", interval: null, amountCents: null, rateBp: bp, unit: "sponsorship", charge: `${bp / 100}% of each sponsorship` }));
  // One-time items: publishing one article in a paid package, and each advertisement (publishPackages.ts, adCatalog.ts)
  const once = (id: string, name: string, description: string, unit: string, features: string[] = []) => {
    const cents = prices.oneTime(id);
    items.push(lensItem(id, "fee", name, { basis: "one_time", description, interval: null, amountCents: cents, unit, features, effectiveFrom: since(id), charge: `${aud(cents)} once` }));
  };
  if (payPerArticleOn()) {
    const text = perArticleText({ creator: prices.oneTime(articleItem("creator")), professional: prices.oneTime(articleItem("professional")) });
    for (const tier of ["creator", "professional"] as const) once(articleItem(tier), `Publish one article (${TIER_LABEL[tier]})`, text[tier].desc, "article", text[tier].features);
  }
  for (const a of Object.values(AD_CATALOG)) once(adItem(a.format), `Advertisement: ${a.label}`, a.note, "issue");
  return items;
}

/** The Lens Academic plans, from AcademicPlanSetting. */
async function academicItems() {
  const [rows, stamps] = await Promise.all([academicPlanRows(), prisma.academicPlanSetting.findMany({ select: { plan: true, updatedAt: true } }).catch(() => [])]);
  const at = new Map(stamps.map((s) => [s.plan, s.updatedAt.toISOString()]));
  return INSTITUTION_PLANS.map((p) => {
    const r = rows[p];
    const limits = limitsOf(r);
    return {
      ...BASE,
      id: `${ACADEMIC_ITEM_PREFIX}${p}`,
      kind: "plan",
      name: r.label,
      description: r.summary,
      currency: r.currency.toUpperCase(),
      basis: r.basis,
      interval: r.basis === "period" ? (r.months === 1 ? "month" : "year") : null,
      amountCents: r.amountCents,
      features: featureLines(r),
      limits: { members: limits.members, departments: limits.departments, submissionsPerMonth: limits.submissionsPerMonth, scansPerMonth: limits.scansPerMonth, months: limits.months, analyticsExport: limits.analyticsExport, profilePage: limits.profilePage, support: limits.support },
      effectiveFrom: at.get(p) ?? null,
      status: r.retired ? "legacy" : "active",
      // invoiced through Lens's Stripe account (lib/institutionBilling.ts), with no Stripe Price
      soldVia: r.basis === "free" ? [] : ["stripe"],
      stripe: null,
      // older fields (NexBoard plan 13zz18 reader)
      group: "lens_academic",
      charge: chargeText(r),
      months: r.months,
      gstIncluded: null,
      retired: r.retired,
      stripePriceId: null,
      changeable: true,
    };
  });
}

/** catalogueVersion: a hash of every item as Lens holds it (Stripe's live readings and promo codes left out: Lens does not hold them). */
export function versionOf(items: { stripe?: unknown }[]): string {
  const held = items.map(({ stripe: _live, ...rest }) => rest); // eslint-disable-line @typescript-eslint/no-unused-vars
  return createHash("sha256").update(JSON.stringify(held)).digest("hex").slice(0, 16);
}

async function heldCatalogue() {
  const items = [...(await academicItems()), ...lensItems(await lensPrices())];
  return { items, catalogueVersion: versionOf(items) };
}

/**
 * GET /api/nexboard/plans (contract plans_v1). The standard's fields, plus the older { version, items[].group/charge/
 * changeable, fees } that NexBoard's first Lens reader (Commercial, plan 13zz18) reads, so both readers work.
 */
export async function plansCatalogue() {
  const [{ items, catalogueVersion }, version, last] = await Promise.all([
    heldCatalogue(),
    appliedCount(),
    prisma.academicPlanChange.findFirst({ where: { appliedAt: { not: null } }, orderBy: { appliedAt: "desc" }, select: { appliedAt: true } }),
  ]);
  const lens = items.filter((i): i is ReturnType<typeof lensItem> => i.group === "lens");
  const refs = lens.flatMap((i) => (i.lookupKey ? [i.lookupKey] : []));
  const prices = await stripePrices(refs.filter((r) => !r.startsWith("price_")), refs.filter((r) => r.startsWith("price_")));
  const lensApplied = (await lensPrices()).since;
  const lastLens = [...lensApplied.values()].sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const productItems = new Map<string, string[]>();
  for (const i of lens) {
    const live = i.lookupKey ? prices?.get(i.lookupKey) : undefined;
    if (live) {
      i.stripe = { ...live, matches: live.amountCents === i.amountCents };
      i.stripePriceId = live.priceId;
      productItems.set(live.productId, [...(productItems.get(live.productId) ?? []), i.id]);
    }
  }
  const promoCodes = prices ? await stripePromoCodes(productItems, lens.filter((i) => i.kind === "plan" && i.basis === "period").map((i) => i.id)) : null;
  const switchable = Object.fromEntries(items.map((i) => [i.id, i.group === "lens_academic" ? ACADEMIC_SWITCHABLE : priceChangeable(i.id) ? ["amountCents"] : []]));
  const changedAt = [last?.appliedAt ?? null, lastLens].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  return {
    data: {
      platform: "lens",
      platformName: "MYHitch Lens",
      catalogueVersion,
      changedAt: changedAt?.toISOString() ?? null,
      items: items.map((i) => ({ ...i, lookupKey: undefined })), // Lens's own lookup key stays here (undefined is left out of the JSON)
      promoCodes: promoCodes ?? [],
      switchable,
      // older fields
      version,
      fees: [{ id: "lens:extra_seat", name: "Extra team seat", amountCents: EXTRA_SEAT_MONTHLY_CENTS, interval: "month", currency: "AUD", changeable: false }],
    },
    meta: { total: items.length, stripeChecked: prices !== null && promoCodes !== null },
  };
}

// --- POST /api/nexboard/plans/changes, NexBoard's older body -----------------------------------------------------

export type ApplyOutcome = { ok: true; version: number; repeated: boolean };

/** Applies one approved change. The same changeId again changes nothing and answers with the current version. */
export async function applyPlanChange(c: PlanChange, body: unknown): Promise<ApplyOutcome> {
  const repeated = await prisma.$transaction(async (tx) => {
    if (await tx.academicPlanChange.findUnique({ where: { changeId: c.changeId } })) return true;
    await tx.academicPlanSetting.upsert({ where: { plan: c.plan }, create: { ...defaultRow(c.plan), ...c.update, plan: c.plan }, update: c.update });
    await tx.academicPlanChange.create({ data: { changeId: c.changeId, plan: c.plan, kind: c.kind, body: body as object } });
    return false;
  });
  cached = null;
  return { ok: true, version: await appliedCount(), repeated };
}

// --- POST /api/nexboard/plans/changes, the standard's plan_change_v1 ---------------------------------------------

export type ChangeData = {
  changeId: string;
  itemId: string;
  action: string;
  effectiveFrom: string | null;
  existingCustomers: string;
  status: "applied" | "scheduled" | "applying" | "refused";
  appliedAt: string | null;
  catalogueVersion: string;
  refusal: Refusal | null;
  affectedCustomers: number;
  manualSteps: string[];
};

/** The parts of a change that make it the same change: sent again with any of these different, it is a 400. */
const sameness = (c: StandardChange) => JSON.stringify([c.itemId, c.action, c.changes, c.effectiveFrom, c.existingCustomers]);

/**
 * Applies one standard change to Lens Academic, or refuses it. A refusal is not stored (sending it again gives the same
 * answer and changes nothing); an applied or scheduled change is, by changeId. Returns "conflict" when the changeId
 * was used for a different change (400).
 */
export async function applyStandardChange(c: StandardChange): Promise<ChangeData | "conflict"> {
  const existing = await prisma.academicPlanChange.findUnique({ where: { changeId: c.changeId } });
  if (existing) {
    const sent = existing.body as Record<string, unknown>;
    if (typeof sent.kind === "string" || !existing.result) return "conflict";
    const before = sent as unknown as StandardChange;
    if (sameness({ ...before, effectiveFrom: before.effectiveFrom ?? null }) !== sameness(c)) return "conflict";
    return changeData(existing);
  }

  const base = { changeId: c.changeId, itemId: c.itemId, action: c.action, effectiveFrom: c.effectiveFrom, existingCustomers: c.existingCustomers, appliedAt: null, affectedCustomers: 0, manualSteps: [] as string[] };
  const refuse = async (refusal: Refusal): Promise<ChangeData> => ({ ...base, status: "refused", refusal, catalogueVersion: (await heldCatalogue()).catalogueVersion });

  // Lens's own plans, article fees and advertisements: their prices, in LensPlanPrice (lensPrices.ts)
  if (priceChangeable(c.itemId) || (await prisma.lensPlanPrice.count({ where: { changeId: c.changeId } }))) {
    const lens = await storeLensPriceChange(c);
    if (lens === "conflict") return lens;
    if ("refused" in lens) return refuse(lens.refused);
    return { ...lens, catalogueVersion: (await heldCatalogue()).catalogueVersion };
  }

  const plan = c.itemId.startsWith(ACADEMIC_ITEM_PREFIX) ? c.itemId.slice(ACADEMIC_ITEM_PREFIX.length) : null;
  if (!plan || !(INSTITUTION_PLANS as readonly string[]).includes(plan)) {
    const known = lensItems(await lensPrices()).some((i) => i.id === c.itemId);
    if (known || c.action === "add")
      return refuse({ code: "needs_development", reason: known ? "Lens's extra seat and commission are set in Lens's code: changing them needs development work." : "A new plan or fee for Lens needs development work." });
    return refuse({ code: "unknown_item", reason: `Lens has no item ${c.itemId}.` });
  }
  const p = plan as InstitutionPlanName;
  const rows = await academicPlanRows();
  const r = standardUpdate(rows[p], c);
  if (!r.ok) return refuse(r.refusal);

  const later = c.effectiveFrom !== null && Date.parse(c.effectiveFrom) > Date.now();
  const affected = c.existingCustomers === "move_at_renewal" ? await prisma.institution.count({ where: { plan: p } }) : 0;
  // Lens emails the institutions' owners and admins itself (nexboardNotices.ts); only without email is it a person's job.
  const manualSteps = affected && !emailConfigured() ? [`Tell the ${affected} institution(s) on the ${rows[p].label} plan about the change, at least 30 days before their next renewal: email is not set up on this Lens server.`] : [];
  const row = await prisma.$transaction(async (tx) => {
    if (!later) await tx.academicPlanSetting.upsert({ where: { plan: p }, create: { ...defaultRow(p), ...r.update, plan: p }, update: r.update });
    return tx.academicPlanChange.create({
      data: {
        changeId: c.changeId,
        plan: p,
        kind: c.action,
        body: c as unknown as object,
        appliedAt: later ? null : new Date(),
        effectiveFrom: c.effectiveFrom ? new Date(c.effectiveFrom) : null,
        pendingUpdate: later ? (r.update as object) : undefined,
        // ponytail: the price when NexBoard sent it; a second change before a scheduled one is due keeps the older price
        result: { affectedCustomers: affected, manualSteps, previousAmountCents: rows[p].amountCents },
      },
    });
  });
  cached = null;
  return changeData(row);
}

type ChangeRow = { changeId: string; plan: string; kind: string; body: unknown; appliedAt: Date | null; effectiveFrom: Date | null; result: unknown };

/** What happened to one change (plan_change_v1 data), from its row. Older-body changes are answered in the same shape. */
async function changeData(row: ChangeRow): Promise<ChangeData> {
  const sent = (row.body ?? {}) as Record<string, unknown>;
  const result = (row.result ?? {}) as { affectedCustomers?: number; manualSteps?: string[] };
  return {
    changeId: row.changeId,
    itemId: `${ACADEMIC_ITEM_PREFIX}${row.plan}`,
    action: typeof sent.action === "string" ? sent.action : row.kind === "retire" ? "retire" : "update",
    effectiveFrom: row.effectiveFrom?.toISOString() ?? null,
    existingCustomers: typeof sent.existingCustomers === "string" ? sent.existingCustomers : "keep",
    status: row.appliedAt ? "applied" : "scheduled",
    appliedAt: row.appliedAt?.toISOString() ?? null,
    catalogueVersion: (await heldCatalogue()).catalogueVersion,
    refusal: null,
    affectedCustomers: result.affectedCustomers ?? 0,
    manualSteps: result.manualSteps ?? [],
  };
}

/** GET /api/nexboard/plans/changes/{changeId}: null when Lens does not know it (refusals are not kept). */
export async function planChangeById(changeId: string): Promise<ChangeData | null> {
  await applyDueChanges();
  const row = await prisma.academicPlanChange.findUnique({ where: { changeId } });
  if (row) return changeData(row);
  const lens = await lensChangeById(changeId);
  return lens ? { ...lens, catalogueVersion: (await heldCatalogue()).catalogueVersion } : null;
}

/** Applies every scheduled change whose effectiveFrom has come, oldest first. Each is claimed once, so two servers can't apply one twice. */
async function applyDueChanges() {
  const due = await prisma.academicPlanChange.findMany({ where: { appliedAt: null, effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: "asc" } });
  for (const d of due) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.academicPlanChange.updateMany({ where: { changeId: d.changeId, appliedAt: null }, data: { appliedAt: new Date() } });
      if (claimed.count !== 1) return;
      const update = (d.pendingUpdate ?? {}) as Partial<AcademicPlanRow>;
      await tx.academicPlanSetting.upsert({ where: { plan: d.plan }, create: { ...defaultRow(d.plan), ...update, plan: d.plan }, update });
    });
    cached = null;
  }
}

