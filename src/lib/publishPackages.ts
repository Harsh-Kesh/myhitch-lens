/**
 * Pay per publication (developer specification v1.0, sections 2 and 4). An individual author picks a package for each
 * article when they submit it: Free (within the monthly quota), Creator (AU$9.99) or Professional (AU$19.99), each a
 * one-time payment made only AFTER MYHitch approves the article. Business stays a monthly subscription whose members
 * publish at no extra cost. The package decides that one article's limits (magazine pages, pages per article, video),
 * not an indefinite paid tier.
 *
 * Authors already on a recurring Creator or Professional plan keep what they paid for: articles in their plan's
 * package (or below) are included at no charge while the plan lasts.
 *
 * Plain data and pure functions (no server imports), so the submit page, the server and the tests share them.
 */

import { formatAud, PLANS, type PlanCode, type PlanEntitlements } from "./plans";

/** The switch for pay per publication: on unless LENS_PAY_PER_ARTICLE=false (the rollback). */
export function payPerArticleOn(): boolean {
  return process.env.LENS_PAY_PER_ARTICLE !== "false";
}

/** Creator and Professional are bought per article now; only Business (and Free) are plans you switch to. */
export const PER_ARTICLE_NOT_A_PLAN =
  "Creator and Professional are now paid once per article, after MYHitch approves it: pick the package when you submit. Business stays a monthly plan.";

/** True when [plan] can't be started as a recurring plan any more (it's bought per article). */
export function soldPerArticle(plan: unknown): boolean {
  return payPerArticleOn() && (plan === "creator" || plan === "professional");
}

export const PUBLISH_TIERS = ["free", "creator", "professional", "business"] as const;
export type PublishTier = (typeof PUBLISH_TIERS)[number];

/** What each paid package charges for one approved article, in AUD cents. */
export type ArticleFees = Record<"creator" | "professional", number>;
/** The fees until NexBoard changes them (proposed prices, spec section 2). The fees now: articleFees() in lensPrices.ts. */
export const ARTICLE_FEE_CENTS: ArticleFees = { creator: 999, professional: 1999 };

/** Articles of a package one author may submit per calendar month; null = unlimited (spec: caps retained for now). */
export const MONTHLY_CAP: Record<PublishTier, number | null> = { free: 2, creator: 10, professional: null, business: null };

export const TIER_LABEL: Record<PublishTier, string> = { free: "Free", creator: "Creator", professional: "Professional", business: "Business" };

export function isPublishTier(v: unknown): v is PublishTier {
  return typeof v === "string" && (PUBLISH_TIERS as readonly string[]).includes(v);
}

/** The limits one article published in [tier] gets. */
export function tierEntitlements(tier: PublishTier): PlanEntitlements {
  return PLANS[tier].entitlements;
}

export interface PackageOption {
  tier: PublishTier;
  /** What the author pays once the article is approved; 0 when free or included in their plan. */
  feeCents: number;
  /** Included in the author's Business or (legacy) recurring plan. */
  included: boolean;
  /** Articles of this package submitted this month, and the cap (null = unlimited). */
  used: number;
  cap: number | null;
  /** Why it can't be chosen now; null when it can. */
  unavailable: string | null;
}

const RANK: Record<PublishTier, number> = { free: 0, creator: 1, professional: 2, business: 3 };

/**
 * The packages an author can choose for a new article. [plan] is the author's recurring plan as it stands (Free when
 * they have none; Business for a company's members); [used] counts this month's submissions by package;
 * [fees] are the fees offered now.
 */
export function packageOptions(plan: PlanCode, used: Partial<Record<PublishTier, number>>, fees: ArticleFees = ARTICLE_FEE_CENTS): PackageOption[] {
  const option = (tier: PublishTier, feeCents: number, included: boolean): PackageOption => {
    const cap = MONTHLY_CAP[tier];
    const n = used[tier] ?? 0;
    return { tier, feeCents, included, used: n, cap, unavailable: cap !== null && n >= cap ? `You've used all ${cap} ${TIER_LABEL[tier]} submissions this month. They reset on the 1st.` : null };
  };
  if (plan === "business") return [option("business", 0, true)];
  return (["free", "creator", "professional"] as const).map((tier) => {
    if (tier === "free") return option("free", 0, false);
    const included = RANK[plan] >= RANK[tier];
    return option(tier, included ? 0 : fees[tier], included);
  });
}

/**
 * What an article sent in [chosen]'s package costs. The fee is locked at the first submission: sent in again in the same
 * package after "changes requested", it keeps the fee it had, even if the price has changed since.
 */
export function lockedFee(chosen: Pick<PackageOption, "tier" | "feeCents">, before: { publishTier: string | null; publishFeeCents: number | null }): number {
  return chosen.feeCents > 0 && before.publishTier === chosen.tier && before.publishFeeCents ? before.publishFeeCents : chosen.feeCents;
}

/** The option for [tier], when the author may choose it now; otherwise why not. */
export function choosePackage(options: PackageOption[], tier: unknown): { ok: true; option: PackageOption } | { ok: false; error: string } {
  const option = options.find((o) => o.tier === tier);
  if (!option) return { ok: false, error: "Choose a publishing package for this article." };
  if (option.unavailable) return { ok: false, error: option.unavailable };
  return { ok: true, option };
}

/** The cheapest package that allows an article of [pages] pages (and video when [hasMedia]); null when none does. */
export function smallestTierFor(options: PackageOption[], pages: number, hasMedia: boolean): PublishTier | null {
  const fits = options.filter((o) => !o.unavailable && tierEntitlements(o.tier).maxPagesPerArticle >= pages && (!hasMedia || tierEntitlements(o.tier).videoEmbeds));
  fits.sort((a, b) => a.feeCents - b.feeCents || RANK[a.tier] - RANK[b.tier]);
  return fits[0]?.tier ?? null;
}

/** "AU$9.99 once approved", "Included in your plan", "Free". */
export function feeLabel(o: Pick<PackageOption, "feeCents" | "included">): string {
  if (o.included) return "Included in your plan";
  return o.feeCents > 0 ? `${formatAud(o.feeCents)} once approved` : "Free";
}

/**
 * Counts this month's submissions per package. Articles submitted before packages existed (tier null) count against
 * the plan their author had, as they did then.
 */
export function countByTier(rows: { publishTier: PublishTier | null }[], plan: PlanCode): Partial<Record<PublishTier, number>> {
  const out: Partial<Record<PublishTier, number>> = {};
  for (const r of rows) {
    const t = r.publishTier ?? plan;
    out[t] = (out[t] ?? 0) + 1;
  }
  return out;
}
