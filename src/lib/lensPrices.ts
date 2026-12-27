import "server-only";

import { Prisma, type LensPlanPrice } from "@/generated/prisma/client";

import type { Refusal, StandardChange } from "@/lib/academicPlanRules";
import { AD_CATALOG, type AdProduct } from "@/lib/adCatalog";
import {
  changedPlanKey,
  adItem,
  articleItem,
  isOneTimeItem,
  itemPlan,
  lensPriceUpdate,
  newStripePrice,
  PAID_PLANS,
  portalSteps,
  pricesFrom,
  type Prices,
  type StripePrices,
} from "@/lib/lensPriceRules";
import type { PlanCode } from "@/lib/plans";
import { getPortalSubscription, subscriptionsViaPortal } from "@/lib/portalPayments";
import { prisma } from "@/lib/prisma";
import type { ArticleFees } from "@/lib/publishPackages";
import { getBillingStripe } from "@/lib/stripe";

/**
 * Lens's plan prices from the database (LensPlanPrice; the rules are in lensPriceRules.ts). Checkout, the pricing page,
 * the billing page, the MYHitch app (through the hub) and NexBoard's plans_v1 all read lensPrices().
 */

// ponytail: a 30-second in-process cache; a price applied on another replica shows here within 30 seconds.
let cached: { at: number; prices: Prices } | null = null;
const TTL_MS = 30_000;

export async function lensPrices(): Promise<Prices> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.prices;
  const rows = await prisma.lensPlanPrice
    .findMany({ where: { appliedAt: { not: null } }, select: { changeId: true, itemId: true, amountCents: true, portalPlanKey: true, stripePriceId: true, appliedAt: true } })
    .catch((e) => {
      // the table not there yet (before the migration): the prices in plans.ts, which are what Stripe charges then
      console.error("[plans] Lens prices could not be read; using plans.ts", e instanceof Error ? e.message : e);
      return [];
    });
  cached = { at: Date.now(), prices: pricesFrom(rows) };
  return cached.prices;
}

/** The price offered to new customers, per plan and interval (null for Free), for the pages that show prices. */
export type OfferedPrices = Record<PlanCode, { month: number | null; year: number | null }>;

export async function offeredPrices(): Promise<OfferedPrices> {
  const p = await lensPrices();
  const out = { free: { month: null, year: null } } as OfferedPrices;
  for (const plan of PAID_PLANS) out[plan] = { month: p.offer(plan, "month").amountCents, year: p.offer(plan, "year").amountCents };
  return out;
}

/** What publishing one approved article costs now, per paid package. */
export async function articleFees(): Promise<ArticleFees> {
  const p = await lensPrices();
  return { creator: p.oneTime(articleItem("creator")), professional: p.oneTime(articleItem("professional")) };
}

/** The advertising rate card with the prices offered now. */
export async function adProducts(): Promise<AdProduct[]> {
  const p = await lensPrices();
  return Object.values(AD_CATALOG).map((a) => ({ ...a, cents: p.oneTime(adItem(a.format)) }));
}

// --- plan_change_v1 on a Lens plan item ---------------------------------------------------------------------------

export type LensChange = {
  changeId: string;
  itemId: string;
  action: string;
  effectiveFrom: string | null;
  existingCustomers: string;
  status: "applied" | "scheduled" | "applying";
  appliedAt: string | null;
  refusal: null;
  affectedCustomers: number;
  manualSteps: string[];
};

export function lensChange(row: LensPlanPrice, now = Date.now()): LensChange {
  const result = (row.result ?? {}) as { affectedCustomers?: number; manualSteps?: string[] };
  return {
    changeId: row.changeId,
    itemId: row.itemId,
    action: "update",
    effectiveFrom: row.effectiveFrom?.toISOString() ?? null,
    existingCustomers: row.existingCustomers,
    status: row.appliedAt ? "applied" : row.effectiveFrom && row.effectiveFrom.getTime() > now ? "scheduled" : "applying",
    appliedAt: row.appliedAt?.toISOString() ?? null,
    refusal: null,
    affectedCustomers: result.affectedCustomers ?? 0,
    // what a person has to do is done once the price is applied
    manualSteps: row.appliedAt ? [] : (result.manualSteps ?? []),
  };
}

/** The parts of a change that make it the same change. */
const sameness = (c: Pick<StandardChange, "itemId" | "action" | "changes" | "effectiveFrom" | "existingCustomers">) => JSON.stringify([c.itemId, c.action, c.changes, c.effectiveFrom ?? null, c.existingCustomers]);

const paidOn = (plan: string, interval: string) => ({ plan: plan as PlanCode, interval: interval as "month" | "year", status: { in: ["active" as const, "past_due" as const] }, stripeSubscriptionId: { not: null } });

/**
 * Stores one approved price change on lens:<plan> or lens:<plan>_year and applies it when it can: at once on Lens's own
 * Stripe (a new Stripe Price), or, through the Portal, once the Portal knows its new plan_key (manualSteps say how).
 * "conflict" when the changeId was used for a different change (400).
 */
export async function storeLensPriceChange(c: StandardChange): Promise<LensChange | { refused: Refusal } | "conflict"> {
  const existing = await prisma.lensPlanPrice.findUnique({ where: { changeId: c.changeId } });
  if (existing) return sameness(existing.body as unknown as StandardChange) === sameness(c) ? lensChange(existing) : "conflict";

  // A one-time item (an article's fee, an advertisement) has no Stripe Price and no Portal plan: Lens charges the amount
  // it holds, so the new price is offered as soon as it is due. A price already locked on a submission or booking stays.
  if (isOneTimeItem(c.itemId)) {
    const r = lensPriceUpdate(c);
    if (!r.ok) return { refused: r.refusal };
    return save(c, { amountCents: r.amountCents, portalPlanKey: null, result: { affectedCustomers: 0, manualSteps: [], previousAmountCents: (await lensPrices()).oneTime(c.itemId) } });
  }

  const target = itemPlan(c.itemId);
  if (!target) return { refused: { code: "unknown_item", reason: `Lens has no plan ${c.itemId} whose price it can change.` } };
  const r = lensPriceUpdate(c);
  if (!r.ok) return { refused: r.refusal };
  const viaPortal = subscriptionsViaPortal();
  if (!viaPortal && !getBillingStripe()) return { refused: { code: "needs_development", reason: "Lens plan billing is not set up on this server (no Stripe key, and plans are not billed through the Portal)." } };

  const offer = (await lensPrices()).offer(target.plan, target.interval);
  const newKey = viaPortal ? changedPlanKey(target.plan, target.interval, c.changeId) : null;
  const affected = c.existingCustomers === "move_at_renewal" ? await prisma.subscription.count({ where: paidOn(target.plan, target.interval) }) : 0;
  const manualSteps = newKey ? portalSteps(target.plan, target.interval, r.amountCents, offer.portalPlanKey, newKey) : [];
  return save(c, { amountCents: r.amountCents, portalPlanKey: newKey, result: { affectedCustomers: affected, manualSteps, previousAmountCents: offer.amountCents } });
}

/** Keeps the change and applies it if it is due. */
async function save(c: StandardChange, data: { amountCents: number; portalPlanKey: string | null; result: object }): Promise<LensChange | "conflict"> {
  try {
    await prisma.lensPlanPrice.create({
      data: {
        ...data,
        changeId: c.changeId,
        itemId: c.itemId,
        existingCustomers: c.existingCustomers,
        effectiveFrom: c.effectiveFrom ? new Date(c.effectiveFrom) : null,
        body: c as unknown as object,
      },
    });
  } catch (e) {
    // sent twice at once: the other call stored it
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  await advancePriceChanges(c.changeId);
  const row = await prisma.lensPlanPrice.findUnique({ where: { changeId: c.changeId } });
  return sameness(row!.body as unknown as StandardChange) === sameness(c) ? lensChange(row!) : "conflict";
}

/** GET plans/changes/{changeId} for a Lens price; null when Lens does not know it. */
export async function lensChangeById(changeId: string): Promise<LensChange | null> {
  await advancePriceChanges(changeId);
  const row = await prisma.lensPlanPrice.findUnique({ where: { changeId } });
  return row ? lensChange(row) : null;
}

/** Stands for no one: asking the Portal about this account only tells whether it knows a plan_key. */
const PROBE_ACCOUNT = "lens-plan-key-check";

export interface PriceDeps {
  stripe(): StripePrices | null;
  /** True when the Portal's billing_plans has [planKey] for Lens. */
  portalKnows(planKey: string): Promise<boolean>;
}

const defaultDeps: PriceDeps = {
  stripe: () => getBillingStripe() as unknown as StripePrices | null,
  // The Portal answers "not_found" for a plan_key it does not have, before it looks for the customer.
  portalKnows: async (planKey) => (await getPortalSubscription({ auth0_user_id: PROBE_ACCOUNT, plan_key: planKey })).ok,
};

/**
 * Applies every stored price change that is due and can be applied, oldest first: on Lens's own Stripe it creates the
 * new Stripe Price; through the Portal it waits until the Portal knows the new plan_key. Run by the jobs worker every
 * minute, and for one change when NexBoard sends or reads it. Each change is applied once (claimed by appliedAt).
 */
export async function advancePriceChanges(only?: string, deps: PriceDeps = defaultDeps): Promise<number> {
  const due = await prisma.lensPlanPrice.findMany({
    where: { appliedAt: null, ...(only ? { changeId: only } : {}), OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: new Date() } }] },
    orderBy: { createdAt: "asc" },
  });
  let applied = 0;
  for (const r of due) {
    const target = itemPlan(r.itemId);
    if (!target && !isOneTimeItem(r.itemId)) continue;
    try {
      if (!target) {
        // a one-time item: nothing to set up first
      } else if (r.portalPlanKey) {
        if (!(await deps.portalKnows(r.portalPlanKey))) continue;
      } else if (!r.stripePriceId) {
        const stripe = deps.stripe();
        if (!stripe) continue;
        const offered = (await lensPrices()).offer(target.plan, target.interval).stripePriceId;
        const id = await newStripePrice(stripe, target.plan, target.interval, r.amountCents, r.changeId, offered);
        await prisma.lensPlanPrice.update({ where: { changeId: r.changeId }, data: { stripePriceId: id } });
      }
      const claimed = await prisma.lensPlanPrice.updateMany({ where: { changeId: r.changeId, appliedAt: null }, data: { appliedAt: new Date() } });
      applied += claimed.count;
      cached = null;
    } catch (e) {
      console.error("[plans] a Lens price change could not be applied yet", { changeId: r.changeId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return applied;
}
