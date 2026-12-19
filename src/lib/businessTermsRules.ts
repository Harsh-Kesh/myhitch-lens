/**
 * Business accounts and their own terms (contracts business_accounts_v1 and account_terms_v1; platform data standard,
 * "Business accounts and their own terms", NexBoard plan 13zz66). Pure: no database, so the tests run it directly.
 * businessTerms.ts loads the rows and applies the terms to billing.
 *
 * A business on Lens is a company (Organization; its accountId is its owner's User id, the id subscriptions_v1 uses for
 * the plan the owner pays) or a Lens Academic institution (its Institution id). Its own terms are a fee rate on the
 * Exchange Hub sponsorships of its articles, and a percentage off or on top of its plan's list price.
 */
import { createHash } from "node:crypto";

import type { NoticeEmailInput } from "@/lib/email/templates";
import { PLATFORM_FEES, type PlatformFeeType } from "@/lib/platformConfig";

export type RefusalCode = "unknown_account" | "invalid_value" | "not_supported" | "needs_development";
export type Refusal = { code: RefusalCode; reason: string };
export type AccountType = "organization" | "institution";

/** The catalogue's sponsorship commission in basis points (plans_v1 lens:sponsorship_commission). */
export const LIST_FEE_BP = Math.round(PLATFORM_FEES.sponsorship * 10_000);

/** MYHitch's fee (AUD, to the cent) on [gross]: the business's own rate when it has one, else the catalogue's. */
export function feeAmount(type: PlatformFeeType, gross: number, rateBp: number | null = null): number {
  const rate = rateBp === null ? PLATFORM_FEES[type] : rateBp / 10_000;
  return Math.round(gross * rate * 100) / 100;
}

/** A plan price after a subscription adjustment, rounded to the cent. */
export const adjustedCents = (listCents: number, adjustBp: number | null | undefined) => Math.round((listCents * (10_000 + (adjustBp ?? 0))) / 10_000);

export const emailHash = (email: string | null | undefined) => (email?.trim() ? createHash("sha256").update(email.trim().toLowerCase()).digest("hex") : null);

/** Lens keeps countries as names from a fixed list; anything else is unknown (the counts_v1 rule). */
const ISO2: Record<string, string> = { Australia: "AU", "New Zealand": "NZ", "United Kingdom": "GB", "United States": "US", Canada: "CA", Singapore: "SG" };
export const countryCode = (name: string | null | undefined) => (name ? (ISO2[name] ?? null) : null);

/** An ABN as 11 digits, or null. */
export function abnDigits(abn: string | null | undefined): string | null {
  const d = (abn ?? "").replace(/\s/g, "");
  return /^\d{11}$/.test(d) ? d : null;
}

// --- POST .../terms: the request ---------------------------------------------------------------------------------

export type TermsRequest = {
  termsId: string;
  accountId: string;
  fee: { rateBp: number } | { amountCents: number } | { reset: true } | null;
  subscriptionAdjustBp: number | null;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  notice: boolean;
  reason: string | null;
  /** The request as sent: the same termsId sent again must match it. */
  body: Record<string, unknown>;
  /** Set when a value is wrong: the terms are refused with it. */
  refusal: Refusal | null;
};

const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
const whole = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * Reads a terms request. A body that is not one (not an object, no termsId) is a 400 sentence; a wrong value makes
 * a request that is refused with invalid_value (a 200), as the standard says.
 */
export function parseTerms(raw: unknown, accountId: string, now: Date): { error: string } | TermsRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "The body must be a JSON object." };
  const b = raw as Record<string, unknown>;
  if (typeof b.termsId !== "string" || !b.termsId.trim() || b.termsId.length > 100) return { error: "termsId is needed: a string of up to 100 characters." };
  const body = {
    fee: b.fee ?? null,
    subscriptionAdjustBp: b.subscriptionAdjustBp ?? null,
    effectiveFrom: b.effectiveFrom ?? null,
    effectiveUntil: b.effectiveUntil ?? null,
    notice: b.notice ?? false,
    reason: b.reason ?? null,
  };
  const problems: string[] = [];
  let fee: TermsRequest["fee"] = null;
  if (body.fee !== null) {
    const f = body.fee as Record<string, unknown>;
    const keys = f && typeof f === "object" && !Array.isArray(f) ? Object.keys(f) : [];
    if (keys.length === 1 && keys[0] === "rateBp" && whole(f.rateBp, 0, 10_000)) fee = { rateBp: f.rateBp as number };
    else if (keys.length === 1 && keys[0] === "amountCents" && whole(f.amountCents, 0, 100_000_000)) fee = { amountCents: f.amountCents as number };
    else if (keys.length === 1 && f.reset === true) fee = { reset: true };
    else problems.push('fee must be { "rateBp": 0..10000 }, { "amountCents": a whole number of cents } or { "reset": true }.');
  }
  if (body.subscriptionAdjustBp !== null && !whole(body.subscriptionAdjustBp, -10_000, 10_000)) problems.push("subscriptionAdjustBp must be a whole number from -10000 to 10000.");
  if (body.effectiveFrom !== null && !isIso(body.effectiveFrom)) problems.push("effectiveFrom must be an ISO time.");
  if (body.effectiveUntil !== null && !isIso(body.effectiveUntil)) problems.push("effectiveUntil must be an ISO time or null.");
  if (typeof body.notice !== "boolean") problems.push("notice must be true or false.");
  if (body.reason !== null && (typeof body.reason !== "string" || body.reason.length > 1000)) problems.push("reason must be text of up to 1000 characters.");
  const from = isIso(body.effectiveFrom) ? new Date(body.effectiveFrom) : now;
  const until = isIso(body.effectiveUntil) ? new Date(body.effectiveUntil) : null;
  if (until && until.getTime() <= Math.max(from.getTime(), now.getTime())) problems.push("effectiveUntil must be later than effectiveFrom and now.");
  if (body.fee === null && body.subscriptionAdjustBp === null) problems.push("Send a fee, a subscriptionAdjustBp or both.");
  return {
    termsId: b.termsId,
    accountId,
    fee,
    subscriptionAdjustBp: whole(body.subscriptionAdjustBp, -10_000, 10_000) ? (body.subscriptionAdjustBp as number) : null,
    effectiveFrom: from,
    effectiveUntil: until,
    notice: body.notice === true,
    reason: typeof body.reason === "string" ? body.reason : null,
    body: { accountId, ...body },
    refusal: problems.length ? { code: "invalid_value", reason: problems.join(" ") } : null,
  };
}

/** True when a stored request was sent with the same details (so the same termsId gets the same answer). */
export const sameRequest = (stored: unknown, sent: Record<string, unknown>) => canonical(stored) === canonical(sent);
// keys sorted: Postgres JSONB does not keep the order they were written in
const canonical = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** What Lens cannot do with terms for this kind of business, or null. */
export function unsupported(r: TermsRequest, type: AccountType): Refusal | null {
  if (r.fee && "amountCents" in r.fee) return { code: "not_supported", reason: "Lens takes no per-unit fee: its only fee is a percentage of each Exchange Hub sponsorship (send rateBp)." };
  if (r.fee && type === "institution") return { code: "not_supported", reason: "Lens takes no fee on a Lens Academic institution's sales: send only subscriptionAdjustBp." };
  return null;
}

// --- the terms in effect -----------------------------------------------------------------------------------------

export type TermsRow = {
  termsId: string;
  accountId: string;
  accountType: string;
  feeRateBp: number | null;
  feeAmountCents: number | null;
  subscriptionAdjustBp: number | null;
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  status: string;
  appliedAt: Date | null;
  noticeSentAt: Date | null;
  syncedTo: string | null;
  endedAt: Date | null;
  result: unknown;
  createdAt: Date;
};

/**
 * The terms in effect at [at] for one business: the newest not refused that has started (a later termsId replaces the
 * earlier ones from its effectiveFrom), or null once its effectiveUntil has passed (back to the catalogue).
 */
export function activeTerms<T extends Pick<TermsRow, "status" | "effectiveFrom" | "effectiveUntil" | "createdAt">>(rows: T[], at: Date): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (r.status === "refused" || r.effectiveFrom.getTime() > at.getTime()) continue;
    if (!best || r.effectiveFrom.getTime() > best.effectiveFrom.getTime() || (r.effectiveFrom.getTime() === best.effectiveFrom.getTime() && r.createdAt.getTime() > best.createdAt.getTime())) best = r;
  }
  return best && (!best.effectiveUntil || best.effectiveUntil.getTime() > at.getTime()) ? best : null;
}

/** The full terms a request sets: a part it leaves out is carried over from the terms in effect when it starts. */
export function termsValues(r: TermsRequest, before: Pick<TermsRow, "feeRateBp" | "subscriptionAdjustBp"> | null) {
  return {
    feeRateBp: r.fee === null ? (before?.feeRateBp ?? null) : "rateBp" in r.fee ? r.fee.rateBp : null,
    subscriptionAdjustBp: r.subscriptionAdjustBp ?? before?.subscriptionAdjustBp ?? null,
  };
}

/** account_terms_v1 data, from a stored row. */
export function termsData(row: TermsRow) {
  const result = (row.result ?? {}) as { refusal?: Refusal | null; manualSteps?: string[] };
  return {
    termsId: row.termsId,
    accountId: row.accountId,
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil?.toISOString() ?? null,
    status: row.status as "applied" | "scheduled" | "refused",
    appliedAt: row.appliedAt?.toISOString() ?? null,
    refusal: row.status === "refused" ? (result.refusal ?? null) : null,
    noticeSentAt: row.noticeSentAt?.toISOString() ?? null,
    manualSteps: row.status === "refused" ? [] : (result.manualSteps ?? []),
  };
}

// --- GET business-accounts: one row --------------------------------------------------------------------------------

export type BusinessSubscription = {
  subscriptionId: string | null;
  itemId: string;
  status: string;
  currency: string;
  interval: "month" | "year";
  listAmountCents: number;
  amountCents: number;
  renewsAt: string | null;
};

export type BusinessIn = {
  accountId: string;
  type: AccountType;
  portalUserId: string | null;
  email: string | null;
  name: string;
  abn: string | null;
  country: string | null;
  status: "active" | "pending" | "suspended" | "closed";
  createdAt: Date;
  /** Its subscriptions at their list price (amountCents is set here from its terms). */
  subscriptions: Omit<BusinessSubscription, "amountCents">[];
};

/** One business_accounts_v1 row: what it pays and the fee MYHitch takes, after the terms in effect at [now]. */
export function accountRow(b: BusinessIn, terms: TermsRow[], now: Date) {
  const t = activeTerms(terms, now);
  return {
    accountId: b.accountId,
    portalUserId: b.portalUserId,
    emailHash: emailHash(b.email),
    name: b.name,
    legalName: null,
    abn: b.abn,
    country: b.country,
    status: b.status,
    createdAt: b.createdAt.toISOString(),
    subscriptions: b.subscriptions.map((s) => ({ ...s, amountCents: adjustedCents(s.listAmountCents, t?.subscriptionAdjustBp) })),
    // a company's articles earn sponsorships, MYHitch's commission is taken on them; an institution has no fee on Lens
    fees:
      b.type === "organization"
        ? [{ itemId: "lens:sponsorship_commission", basis: "percent", rateBp: t?.feeRateBp ?? LIST_FEE_BP, amountCents: null, unit: "sponsorship", listRateBp: LIST_FEE_BP, listAmountCents: null }]
        : [],
    terms: t
      ? { termsId: t.termsId, feeRateBp: t.feeRateBp, feeAmountCents: t.feeAmountCents, subscriptionAdjustBp: t.subscriptionAdjustBp, from: t.effectiveFrom.toISOString(), until: t.effectiveUntil?.toISOString() ?? null }
      : null,
  };
}

// --- the notice --------------------------------------------------------------------------------------------------

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const pct = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** The email that tells a business about its new terms (sent when NexBoard asks, because it pays more). */
export function termsNoticeEmail(p: { name: string; feeRateBp: number | null; feeChanged: boolean; subscriptionAdjustBp: number | null; adjustChanged: boolean; from: Date; until: Date | null; institution: boolean }): Omit<NoticeEmailInput, "origin"> {
  const when = DATE.format(p.from);
  const lines: string[] = [];
  if (p.feeChanged) lines.push(`From ${when}, MYHitch's fee on the Exchange Hub sponsorships of ${p.name}'s articles is ${pct(p.feeRateBp ?? LIST_FEE_BP)} of each sponsorship.`);
  if (p.adjustChanged) {
    const adj = p.subscriptionAdjustBp ?? 0;
    lines.push(
      adj === 0
        ? `From your first renewal on or after ${when}, your Lens plan renews at its list price.`
        : `From your first renewal on or after ${when}, your Lens plan renews at ${pct(Math.abs(adj))} ${adj < 0 ? "below" : "above"} its list price.`,
    );
  }
  if (p.until) lines.push(`These terms end on ${DATE.format(p.until)}; after that, the standard prices and fees apply again.`);
  lines.push("You don't need to do anything.");
  return {
    subject: `New terms for ${p.name} on MYHitch Lens`,
    eyebrow: "Your terms",
    headline: `${p.name}'s terms are changing on ${when}`,
    lines,
    box: null,
    action: p.institution ? { label: "Open the Institution Console", path: "/institution/plan" } : { label: "Open Plan & billing", path: "/billing" },
    why: `You're getting this because you manage ${p.name} on MYHitch Lens. It is about your account, so it is sent even if you turned off update emails.`,
  };
}
