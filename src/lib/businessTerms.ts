import "server-only";

import { createHash } from "node:crypto";

import { Prisma } from "@/generated/prisma/client";
import type Stripe from "stripe";

import { academicPlanRows } from "@/lib/academicPlans";
import { findPriceId, parseLookupKey, syncSubscription } from "@/lib/billing";
import {
  accountRow,
  activeTerms,
  adjustedCents,
  abnDigits,
  countryCode,
  sameRequest,
  termsData,
  termsNoticeEmail,
  termsValues,
  unsupported,
  type BusinessIn,
  type Refusal,
  type TermsRequest,
  type TermsRow,
} from "@/lib/businessTermsRules";
import { emailConfigured } from "@/lib/email/resend";
import { renderNoticeEmail } from "@/lib/email/templates";
import { newStripePrice, priceKey, type PaidPlan, type StripePrices } from "@/lib/lensPriceRules";
import { TEST_OR_STAFF_EMAIL } from "@/lib/nexboardLens";
import { keptAcademicPrice } from "@/lib/nexboardNotices";
import { loadSubscriptions } from "@/lib/nexboardRevenue";
import { auth0IdFor } from "@/lib/portalBilling";
import { adjustPortalSubscription, subscriptionsViaPortal } from "@/lib/portalPayments";
import { prisma } from "@/lib/prisma";
import { appBaseUrl, getBillingStripe } from "@/lib/stripe";

/**
 * Business accounts and their own terms (NexBoard plan 13zz66; the rules are in businessTermsRules.ts):
 *
 * - GET /api/nexboard/business-accounts lists every company and Lens Academic institution, what it pays and the fee
 *   MYHitch takes, after its terms.
 * - POST .../terms stores one business's terms (BusinessTerms) and applies them:
 *   - the fee: every Exchange Hub sponsorship of the company's articles approved while they are in effect uses its
 *     rate (feeRateForArticle, read by exchange/actions.ts), and the ledger keeps the fee it took;
 *   - the subscription, on Lens's own Stripe: a "forever" percent_off coupon on the owner's subscription for a
 *     discount; for an increase, a Stripe Price for this business at list x (1 + adjustBp/10000) swapped in with no
 *     proration, so it is charged from the next renewal. At effectiveUntil (or terms that reset it) the coupon is
 *     removed or the list Price swapped back. Through the Portal (SUBSCRIPTIONS_VIA_PORTAL=true) the Portal's adjust
 *     endpoint does it. An institution's plan is invoiced: the next invoice raised at the plan's price is adjusted
 *     (academicAdjustBp, read by the invoice route).
 *   - notice: true: the business is emailed the new terms.
 * The jobs worker (scheduledPublishing.ts) runs syncDueTerms every minute for terms that start or end later.
 */

const LIVE = ["active", "past_due"];

type Person = { id: string; email: string; role: string; suspended: boolean; deletedAt: Date | null; platformIdentity: { myhitchId: string } | null };
export type Business = BusinessIn & { ownerUserId: string | null; orgId: string | null };

const isTestOrStaff = (p: Person | null) => !!p && (p.role === "editor" || p.role === "admin" || (!p.deletedAt && new RegExp(TEST_OR_STAFF_EMAIL).test(p.email.toLowerCase())));
const personSelect = { id: true, email: true, role: true, suspended: true, deletedAt: true, platformIdentity: { select: { myhitchId: true } } } as const;

// ponytail: every business is read and paged in memory; move to SQL paging when there are tens of thousands.
/** Every company and institution, test and staff accounts left out (the counts_v1 rule), ordered by accountId. */
export async function loadBusinesses(): Promise<Business[]> {
  const [orgs, insts, subs, plans] = await Promise.all([
    prisma.organization.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, abn: true, createdAt: true, members: { where: { orgRole: "owner" }, orderBy: { id: "asc" }, take: 1, select: { user: { select: personSelect } } } },
    }),
    prisma.institution.findMany({
      select: { id: true, name: true, country: true, status: true, plan: true, planEndsAt: true, createdAt: true, members: { where: { role: "owner", removedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { user: { select: personSelect } } } },
    }),
    loadSubscriptions(),
    academicPlanRows(),
  ]);
  const out: Business[] = [];
  // ponytail: an owner of two companies is listed once, as their first company (their one plan pays for one)
  const owners = new Set<string>();
  for (const o of orgs) {
    const owner = (o.members[0]?.user ?? null) as Person | null;
    if (isTestOrStaff(owner) || (owner && owners.has(owner.id))) continue;
    if (owner) owners.add(owner.id);
    const abn = abnDigits(o.abn);
    out.push({
      accountId: owner?.id ?? o.id,
      type: "organization",
      ownerUserId: owner?.id ?? null,
      orgId: o.id,
      portalUserId: owner?.platformIdentity?.myhitchId ?? null,
      email: owner?.deletedAt ? null : (owner?.email ?? null),
      name: o.name,
      abn,
      country: abn ? "AU" : null,
      status: !owner ? "pending" : owner.deletedAt ? "closed" : owner.suspended ? "suspended" : "active",
      createdAt: o.createdAt,
      subscriptions: subs
        .filter((s) => owner && s.accountId === owner.id && s.status !== "ended")
        .map((s) => ({ subscriptionId: s.id, itemId: s.itemId, status: s.status, currency: s.currency, interval: s.interval, listAmountCents: s.amountCents, renewsAt: s.currentPeriodEnd })),
    });
  }
  for (const i of insts) {
    const owner = (i.members[0]?.user ?? null) as Person | null;
    if (isTestOrStaff(owner)) continue;
    const plan = plans[i.plan];
    const kept = plan.basis === "period" && plan.amountCents ? await keptAcademicPrice(i.id) : null;
    out.push({
      accountId: i.id,
      type: "institution",
      ownerUserId: owner?.id ?? null,
      orgId: null,
      portalUserId: owner?.platformIdentity?.myhitchId ?? null,
      email: owner?.deletedAt ? null : (owner?.email ?? null),
      name: i.name,
      abn: null,
      country: countryCode(i.country),
      status: i.status === "active" ? "active" : i.status === "pending_owner" ? "pending" : i.status === "suspended" ? "suspended" : "closed",
      createdAt: i.createdAt,
      // invoiced by Lens, not a subscriptions_v1 subscription: no subscriptionId
      subscriptions:
        i.status === "active" && plan.basis === "period" && plan.amountCents
          ? [{ subscriptionId: null, itemId: `academic:${i.plan}`, status: "active", currency: plan.currency.toUpperCase(), interval: plan.months === 1 ? "month" : "year", listAmountCents: kept ?? plan.amountCents, renewsAt: i.planEndsAt?.toISOString() ?? null }]
          : [],
    });
  }
  return out.sort((a, b) => (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0));
}

const termsRows = (where: Prisma.BusinessTermsWhereInput = {}) => prisma.businessTerms.findMany({ where, orderBy: [{ effectiveFrom: "asc" }, { createdAt: "asc" }] }) as Promise<TermsRow[]>;

/** business_accounts_v1: every business, with the terms in effect now. */
export async function listBusinessAccounts(now = new Date()) {
  const [businesses, terms] = await Promise.all([loadBusinesses(), termsRows({ status: { not: "refused" } })]);
  return businesses.map((b) => accountRow(b, terms.filter((t) => t.accountId === b.accountId), now));
}

// --- the fee on a sale --------------------------------------------------------------------------------------------

/**
 * The fee rate (basis points) a company's own terms set for a sale of [articleId] at [at], or null for the catalogue's.
 * The company is the article's (or, for older company articles, its author's company), held by its owner's account.
 */
export async function feeRateForArticle(articleId: string, at = new Date()): Promise<{ rateBp: number; termsId: string } | null> {
  const a = await prisma.article.findUnique({ where: { id: articleId }, select: { orgId: true, authorId: true } });
  if (!a) return null;
  const orgId = a.orgId ?? (await prisma.orgMembership.findFirst({ where: { userId: a.authorId }, orderBy: { id: "asc" }, select: { orgId: true } }))?.orgId;
  if (!orgId) return null;
  const owner = await prisma.orgMembership.findFirst({ where: { orgId, orgRole: "owner" }, orderBy: { id: "asc" }, select: { userId: true } });
  const t = activeTerms(await termsRows({ accountId: owner?.userId ?? orgId, accountType: "organization", status: { not: "refused" }, effectiveFrom: { lte: at } }), at);
  return t?.feeRateBp != null ? { rateBp: t.feeRateBp, termsId: t.termsId } : null;
}

/** The adjustment an institution's terms set on an invoice raised now at its plan's price (null: the list price). */
export async function academicAdjustBp(institutionId: string, at = new Date()): Promise<number | null> {
  return activeTerms(await termsRows({ accountId: institutionId, accountType: "institution", status: { not: "refused" }, effectiveFrom: { lte: at } }), at)?.subscriptionAdjustBp ?? null;
}

// --- POST and GET .../terms ---------------------------------------------------------------------------------------

/** account_terms_v1 data for a terms request, storing and applying it; "conflict" when the termsId was used for different terms (400). */
export async function storeTerms(r: TermsRequest, now = new Date()) {
  const existing = await prisma.businessTerms.findUnique({ where: { termsId: r.termsId } });
  if (existing) return sameRequest(existing.body, r.body) ? termsData(existing as TermsRow) : "conflict";

  const business = (await loadBusinesses()).find((b) => b.accountId === r.accountId) ?? null;
  const refusal: Refusal | null = !business ? { code: "unknown_account", reason: `Lens has no business account ${r.accountId}.` } : (r.refusal ?? unsupported(r, business.type));
  const before = refusal ? null : activeTerms(await termsRows({ accountId: r.accountId }), r.effectiveFrom);
  const values = termsValues(r, before);
  const later = r.effectiveFrom.getTime() > now.getTime();
  try {
    await prisma.businessTerms.create({
      data: {
        termsId: r.termsId,
        accountId: r.accountId,
        accountType: business?.type ?? "organization",
        ...values,
        effectiveFrom: r.effectiveFrom,
        effectiveUntil: r.effectiveUntil,
        reason: r.reason,
        // terms that start now are applied by syncAccount below, once billing has them
        status: refusal ? "refused" : "scheduled",
        body: r.body as Prisma.InputJsonValue,
        result: { refusal, manualSteps: [] },
      },
    });
  } catch (e) {
    // sent twice at once: the other call stored it
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    const row = await prisma.businessTerms.findUnique({ where: { termsId: r.termsId } });
    return sameRequest(row!.body, r.body) ? termsData(row as TermsRow) : "conflict";
  }
  if (!refusal && business) {
    if (r.notice) await sendNotice(r, business, values, before).catch((e) => console.error("[terms] the notice could not be queued", { termsId: r.termsId, error: e instanceof Error ? e.message : String(e) }));
    if (business.type === "organization" && subscriptionsViaPortal()) await pushToPortal(r.termsId).catch((e) => console.error("[terms] the Portal could not be told yet", { termsId: r.termsId, error: e instanceof Error ? e.message : String(e) }));
    // a Stripe failure leaves them "scheduled": the jobs worker applies them on its next run
    if (!later) await syncAccount(r.accountId, now).catch((e) => console.error("[terms] billing could not be updated yet", { termsId: r.termsId, error: e instanceof Error ? e.message : String(e) }));
  }
  return termsData((await prisma.businessTerms.findUnique({ where: { termsId: r.termsId } })) as TermsRow);
}

/** GET .../terms/{termsId}: null when Lens does not know it for this account. */
export async function termsById(accountId: string, termsId: string) {
  const row = await prisma.businessTerms.findUnique({ where: { termsId } });
  return row && row.accountId === accountId ? termsData(row as TermsRow) : null;
}

// --- the notice ---------------------------------------------------------------------------------------------------

async function sendNotice(r: TermsRequest, b: Business, values: ReturnType<typeof termsValues>, before: TermsRow | null) {
  const people =
    b.type === "organization"
      ? b.ownerUserId ? [b.ownerUserId] : []
      : (await prisma.institutionMember.findMany({ where: { institutionId: b.accountId, removedAt: null, role: { in: ["owner", "admin"] } }, select: { userId: true } })).map((m) => m.userId);
  const users = await prisma.user.findMany({ where: { id: { in: people }, deletedAt: null }, select: { id: true, email: true } });
  const notice = termsNoticeEmail({
    name: b.name,
    feeRateBp: values.feeRateBp,
    feeChanged: r.fee !== null && values.feeRateBp !== (before?.feeRateBp ?? null),
    subscriptionAdjustBp: values.subscriptionAdjustBp,
    adjustChanged: r.subscriptionAdjustBp !== null,
    from: r.effectiveFrom,
    until: r.effectiveUntil,
    institution: b.type === "institution",
  });
  const rendered = renderNoticeEmail({ origin: appBaseUrl(), ...notice });
  const rows = users.filter((u) => /^[^\s@]+@[^\s@]+$/.test(u.email)).map((u) => ({ to: u.email, kind: "terms_notice", userId: u.id, subject: rendered.subject, html: rendered.html, text: rendered.text }));
  // Without email set up the notice is logged and recorded, and a person tells the business (manualSteps).
  const manualSteps = emailConfigured() && rows.length ? [] : [`Tell ${b.name} about its new terms by email: ${rows.length ? "email is not set up on this Lens server" : "Lens has no email address for it"}.`];
  if (manualSteps.length) console.info(JSON.stringify({ terms_notice: "lens", termsId: r.termsId, queued: 0 }));
  await prisma.$transaction(async (tx) => {
    if (!manualSteps.length) await tx.emailOutbox.createMany({ data: rows });
    await tx.businessTerms.update({ where: { termsId: r.termsId }, data: { noticeSentAt: new Date(), result: { refusal: null, manualSteps } } });
  });
}

// --- applying the subscription part -------------------------------------------------------------------------------

const COUPON_PREFIX = "lens-terms-";
const couponId = (termsId: string) => `${COUPON_PREFIX}${createHash("sha256").update(termsId).digest("hex").slice(0, 24)}`;
const priceTag = (termsId: string, plan: string, interval: string) => `terms-${termsId}-${plan}-${interval}`;
const couponOf = (d: Stripe.Discount) => {
  const c = d.source?.coupon;
  return typeof c === "string" ? c : (c?.id ?? null);
};

/**
 * Puts the owner's Lens subscription on Lens's own Stripe into the state [adjustBp] asks for, from its next renewal:
 * a discount is our coupon (other discounts, such as a promotion code, are kept), an increase is our Stripe Price on
 * the plan item, 0 or null is neither. Returns the Stripe subscription it set, or null when the owner pays nothing.
 */
async function applyToStripe(userId: string, adjustBp: number | null, termsId: string | null): Promise<string | null> {
  const sub = await prisma.subscription.findUnique({ where: { userId }, select: { stripeSubscriptionId: true, status: true } });
  if (!sub?.stripeSubscriptionId || !LIVE.includes(sub.status)) return null;
  const stripe = getBillingStripe();
  if (!stripe) throw new Error("Lens plan billing has no Stripe key on this server");
  const adj = termsId ? (adjustBp ?? 0) : 0;
  const live = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId, { expand: ["discounts"] });
  const item = live.items.data.find((i) => parseLookupKey(priceKey(i.price)));
  if (!item) throw new Error("the plan's item was not found on the subscription");
  const { plan, interval } = parseLookupKey(priceKey(item.price))!;
  const update: Stripe.SubscriptionUpdateParams = {};

  const discounts = (live.discounts ?? []).filter((d): d is Stripe.Discount => typeof d !== "string");
  const ours = discounts.find((d) => couponOf(d)?.startsWith(COUPON_PREFIX)) ?? null;
  const wantCoupon = adj < 0 ? couponId(termsId!) : null;
  if ((ours ? couponOf(ours) : null) !== wantCoupon) {
    if (wantCoupon) {
      await stripe.coupons.retrieve(wantCoupon).catch(() =>
        stripe.coupons.create({ id: wantCoupon, percent_off: -adj / 100, duration: "forever", name: "MYHitch Lens business terms", metadata: { nexboard_terms: termsId! } }, { idempotencyKey: `lens-coupon-${wantCoupon}` }),
      );
    }
    update.discounts = [...discounts.filter((d) => d !== ours).map((d) => ({ discount: d.id })), ...(wantCoupon ? [{ coupon: wantCoupon }] : [])];
  }

  const onTermsPrice = (item.price.metadata?.nexboard_change ?? "").startsWith("terms-");
  let wantPrice = item.price.id;
  if (adj > 0) {
    const tag = priceTag(termsId!, plan, interval);
    if (item.price.metadata?.nexboard_change !== tag) {
      const listId = onTermsPrice ? await findPriceId(stripe, plan as PaidPlan, interval) : item.price.id;
      const listCents = (onTermsPrice ? await stripe.prices.retrieve(listId) : item.price).unit_amount ?? 0;
      // ponytail: the increase is on the plan's own price; Business extra seats stay at their list price
      wantPrice = await newStripePrice(stripe as unknown as StripePrices, plan as PaidPlan, interval, adjustedCents(listCents, adj), tag, listId);
    }
  } else if (onTermsPrice) wantPrice = await findPriceId(stripe, plan as PaidPlan, interval);
  if (wantPrice !== item.price.id) update.items = [{ id: item.id, price: wantPrice }];

  if (update.discounts || update.items) await syncSubscription(await stripe.subscriptions.update(live.id, { ...update, proration_behavior: "none" }));
  return live.id;
}

/** Tells the Portal one company's terms (it bills the plan): applied, scheduled or refused by the Portal. */
async function pushToPortal(termsId: string): Promise<void> {
  const row = await prisma.businessTerms.findUnique({ where: { termsId } });
  if (!row || row.status === "refused" || row.syncedTo) return;
  const sub = await prisma.subscription.findUnique({ where: { userId: row.accountId }, select: { status: true, stripeSubscriptionId: true } });
  if (!sub?.stripeSubscriptionId || !LIVE.includes(sub.status)) return; // nothing billed now: told once a plan is
  const r = await adjustPortalSubscription({
    termsId,
    auth0UserId: await auth0IdFor(row.accountId),
    planKey: null,
    adjustBp: row.subscriptionAdjustBp ?? 0,
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
  });
  if (!r.ok) throw new Error(`the Portal answered ${r.code}`);
  if (r.data.status === "refused") {
    await prisma.businessTerms.update({ where: { termsId }, data: { status: "refused", result: { refusal: { code: "not_supported", reason: `The Business Portal, which bills this plan, refused it: ${r.data.reason ?? "no reason given"}.` }, manualSteps: [] } } });
    return;
  }
  await prisma.businessTerms.update({ where: { termsId }, data: { syncedTo: "portal" } });
}

/**
 * Brings one business's billing in line with its terms at [now], and marks terms that have started as applied and
 * those that have ended as ended. Through the Portal (or for an institution) there is nothing to call: the Portal
 * applies its own schedule, and an institution's invoice reads its terms when it is raised.
 */
async function syncAccount(accountId: string, now: Date): Promise<void> {
  const rows = await termsRows({ accountId, status: { not: "refused" } });
  if (!rows.length) return;
  const due = rows.filter((r) => r.status === "scheduled" && r.effectiveFrom.getTime() <= now.getTime());
  const ending = rows.filter((r) => r.effectiveUntil && r.effectiveUntil.getTime() <= now.getTime() && !r.endedAt);
  const active = activeTerms(rows, now);
  let syncedTo: string | null = active?.syncedTo ?? null;
  if (rows[0].accountType === "organization" && !subscriptionsViaPortal()) {
    const sub = await prisma.subscription.findUnique({ where: { userId: accountId }, select: { stripeSubscriptionId: true, status: true } });
    const current = sub?.stripeSubscriptionId && LIVE.includes(sub.status) ? sub.stripeSubscriptionId : null;
    // a plan bought after the terms started gets them too (from its first renewal)
    const moved = !!active && (active.subscriptionAdjustBp ?? 0) !== 0 && active.syncedTo !== current;
    if (due.length || ending.length || moved) syncedTo = await applyToStripe(accountId, active?.subscriptionAdjustBp ?? null, active?.termsId ?? null);
  }
  await prisma.$transaction([
    ...due.map((r) => prisma.businessTerms.update({ where: { termsId: r.termsId }, data: { status: "applied", appliedAt: now } })),
    ...ending.map((r) => prisma.businessTerms.update({ where: { termsId: r.termsId }, data: { endedAt: now } })),
    ...(active && !subscriptionsViaPortal() && syncedTo !== active.syncedTo ? [prisma.businessTerms.update({ where: { termsId: active.termsId }, data: { syncedTo } })] : []),
  ]);
}

/**
 * Applies every business's terms that started or ended since the last run, a plan bought by a business whose terms
 * are in effect, and (through the Portal) terms the Portal has not been told yet. Run by the jobs worker every minute.
 */
export async function syncDueTerms(now = new Date()): Promise<void> {
  const rows = await termsRows({ status: { not: "refused" } });
  const viaPortal = subscriptionsViaPortal();
  for (const accountId of new Set(rows.map((r) => r.accountId))) {
    const mine = rows.filter((r) => r.accountId === accountId);
    try {
      if (viaPortal && mine[0].accountType === "organization")
        for (const r of mine.filter((x) => !x.syncedTo && (!x.effectiveUntil || x.effectiveUntil.getTime() > now.getTime()))) await pushToPortal(r.termsId);
      const active = activeTerms(mine, now);
      const due = mine.some((r) => (r.status === "scheduled" && r.effectiveFrom.getTime() <= now.getTime()) || (r.effectiveUntil && r.effectiveUntil.getTime() <= now.getTime() && !r.endedAt));
      const paying = !viaPortal && mine[0].accountType === "organization" && !!active && (active.subscriptionAdjustBp ?? 0) !== 0;
      if (due || paying) await syncAccount(accountId, now);
    } catch (e) {
      console.error("[terms] a business's terms could not be applied yet", { accountId, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

