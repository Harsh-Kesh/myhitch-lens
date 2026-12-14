/**
 * Lens Academic plans as NexBoard's Commercial section manages them (NexBoard plan 13zz18). Pure: no database, so the
 * tests run these directly. academicPlans.ts reads and writes the rows.
 *
 * A plan's features are its limits, written one per line as "Label: value" (for example "Members: 300"), so NexBoard
 * shows them as text and sends them back edited. Only the labels below are understood; anything else is refused.
 */

import { INSTITUTION_PLANS, PLAN_LIMITS, isInstitutionPlan, type InstitutionPlanName, type PlanLimits } from "@/lib/institutionRules";

export type PlanBasis = "free" | "period" | "quote";
export type SupportTier = PlanLimits["support"];

/** One academic plan as stored (AcademicPlanSetting), without the timestamp. */
export interface AcademicPlanRow {
  plan: InstitutionPlanName;
  label: string;
  summary: string;
  basis: PlanBasis;
  amountCents: number | null;
  currency: string;
  months: number;
  members: number | null;
  departments: number | null;
  submissionsPerMonth: number | null;
  scansPerMonth: number | null;
  analyticsExport: boolean;
  profilePage: boolean;
  support: SupportTier;
  retired: boolean;
}

/** The row a plan has before anything is stored: today's limits, the pilot free and the rest by quote. */
export function defaultRow(plan: InstitutionPlanName): AcademicPlanRow {
  const l = PLAN_LIMITS[plan];
  return {
    plan,
    label: l.label,
    summary: l.summary,
    basis: plan === "pilot" ? "free" : "quote",
    amountCents: null,
    currency: "aud",
    months: l.months,
    members: l.members,
    departments: l.departments,
    submissionsPerMonth: l.submissionsPerMonth,
    scansPerMonth: l.scansPerMonth,
    analyticsExport: l.analyticsExport,
    profilePage: l.profilePage,
    support: l.support,
    retired: false,
  };
}

export const limitsOf = (r: AcademicPlanRow): PlanLimits => ({
  label: r.label,
  summary: r.summary,
  members: r.members,
  departments: r.departments,
  submissionsPerMonth: r.submissionsPerMonth,
  scansPerMonth: r.scansPerMonth,
  months: r.months,
  analyticsExport: r.analyticsExport,
  profilePage: r.profilePage,
  support: r.support,
});

type CountKey = "members" | "departments" | "submissionsPerMonth" | "scansPerMonth";
const COUNTS: [CountKey, string][] = [
  ["members", "Members"],
  ["departments", "Departments"],
  ["submissionsPerMonth", "Submissions a month"],
  ["scansPerMonth", "Scans a month"],
];
const SUPPORT: SupportTier[] = ["help_centre", "tickets", "account_manager"];
const LABELS = [...COUNTS.map(([, l]) => l), "Months", "Analytics export", "Profile page", "Support"];

/** The plan's limits as the feature lines NexBoard shows and edits. */
export function featureLines(r: AcademicPlanRow): string[] {
  return [
    ...COUNTS.map(([k, label]) => `${label}: ${r[k] === null ? "no limit" : r[k]}`),
    `Months: ${r.months}`,
    `Analytics export: ${r.analyticsExport ? "yes" : "no"}`,
    `Profile page: ${r.profilePage ? "yes" : "no"}`,
    `Support: ${r.support}`,
  ];
}

type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] };

/** Feature lines back into limits. Every line must be one of the labels featureLines writes; a missing line keeps its value. */
export function parseFeatureLines(lines: unknown): Parsed<Partial<AcademicPlanRow>> {
  if (!Array.isArray(lines) || !lines.length || lines.length > 20) return { ok: false, problems: ["features must be a list of 1 to 20 lines."] };
  const out: Partial<AcademicPlanRow> = {};
  const problems: string[] = [];
  for (const raw of lines) {
    const m = typeof raw === "string" ? /^\s*([^:]{1,40}):\s*(.{1,40}?)\s*$/.exec(raw) : null;
    if (!m) {
      problems.push(`"${String(raw).slice(0, 60)}" is not "Label: value".`);
      continue;
    }
    const label = m[1].trim().toLowerCase();
    const value = m[2].trim().toLowerCase();
    const count = COUNTS.find(([, l]) => l.toLowerCase() === label);
    if (count) {
      if (value === "no limit") out[count[0]] = null;
      else if (/^\d{1,7}$/.test(value)) out[count[0]] = Number(value);
      else problems.push(`${count[1]} must be a whole number or "no limit".`);
    } else if (label === "months") {
      if (/^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 60) out.months = Number(value);
      else problems.push("Months must be a whole number from 1 to 60.");
    } else if (label === "analytics export" || label === "profile page") {
      if (value !== "yes" && value !== "no") problems.push(`${m[1].trim()} must be yes or no.`);
      else out[label === "analytics export" ? "analyticsExport" : "profilePage"] = value === "yes";
    } else if (label === "support") {
      if ((SUPPORT as string[]).includes(value)) out.support = value as SupportTier;
      else problems.push(`Support must be one of ${SUPPORT.join(", ")}.`);
    } else {
      problems.push(`"${m[1].trim()}" is not a limit Lens Academic has. Use: ${LABELS.join(", ")}.`);
    }
  }
  return problems.length ? { ok: false, problems } : { ok: true, value: out };
}

export const ACADEMIC_ITEM_PREFIX = "academic:";
export const KINDS = ["price", "rename", "describe", "features", "add", "retire"] as const;
export type ChangeKind = (typeof KINDS)[number];

export interface PlanChange {
  changeId: string;
  plan: InstitutionPlanName;
  kind: ChangeKind;
  /** The columns to set. */
  update: Partial<AcademicPlanRow>;
}

/**
 * An approved change from NexBoard: { changeId, itemId: "academic:<plan>", kind, proposed: { name?, description?,
 * features?, basis?, amountCents?, interval? } }. Lens's own subscription plans (itemId "lens:<code>") are refused
 * with a reason: their prices live in Stripe and are not changed this way yet. Every problem is listed.
 */
export function parsePlanChange(raw: unknown): Parsed<PlanChange> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, problems: ["The body must be a JSON object."] };
  const b = raw as Record<string, unknown>;
  const problems: string[] = [];
  const changeId = typeof b.changeId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(b.changeId) ? b.changeId : null;
  if (!changeId) problems.push("changeId must be 1 to 100 letters, digits, - or _.");
  const kind = (KINDS as readonly string[]).includes(b.kind as string) ? (b.kind as ChangeKind) : null;
  if (!kind) problems.push(`kind must be one of ${KINDS.join(", ")}.`);
  if (kind === "add") problems.push("A new Lens Academic plan needs a change to Lens's code (the plan list is fixed): ask the Lens team.");
  const itemId = typeof b.itemId === "string" ? b.itemId : "";
  const plan = itemId.startsWith(ACADEMIC_ITEM_PREFIX) ? itemId.slice(ACADEMIC_ITEM_PREFIX.length) : null;
  if (itemId.startsWith("lens:")) problems.push("Lens's own subscription plans can't be changed through NexBoard yet: their prices are held in Stripe.");
  else if (kind !== "add" && !isInstitutionPlan(plan)) problems.push(`itemId must be one of ${INSTITUTION_PLANS.map((p) => ACADEMIC_ITEM_PREFIX + p).join(", ")}.`);
  const p = b.proposed && typeof b.proposed === "object" && !Array.isArray(b.proposed) ? (b.proposed as Record<string, unknown>) : {};
  const update: Partial<AcademicPlanRow> = {};

  if (kind === "rename") {
    if (typeof p.name === "string" && p.name.trim() && p.name.trim().length <= 60) update.label = p.name.trim();
    else problems.push("proposed.name must be 1 to 60 characters.");
  }
  if (kind === "describe") {
    if (typeof p.description === "string" && p.description.trim() && p.description.trim().length <= 500) update.summary = p.description.trim();
    else problems.push("proposed.description must be 1 to 500 characters.");
  }
  if (kind === "features") {
    const f = parseFeatureLines(p.features);
    if (f.ok) Object.assign(update, f.value);
    else problems.push(...f.problems);
  }
  if (kind === "price") {
    if (p.basis === "free" || p.basis === "quote") {
      update.basis = p.basis;
      update.amountCents = null;
    } else if (p.basis === "period") {
      const cents = p.amountCents;
      const centsOk = typeof cents === "number" && Number.isInteger(cents) && cents >= 100 && cents <= 100_000_000;
      if (!centsOk) problems.push("proposed.amountCents must be a whole number from 100 to 100000000.");
      if (p.interval !== "month" && p.interval !== "year") problems.push('proposed.interval must be "month" or "year".');
      if (centsOk && (p.interval === "month" || p.interval === "year")) {
        update.basis = "period";
        update.amountCents = cents as number;
        update.months = p.interval === "year" ? 12 : 1;
      }
    } else {
      problems.push('An academic plan is charged "period", "free" or "quote" (proposed.basis).');
    }
  }
  if (kind === "retire") update.retired = true;

  return problems.length ? { ok: false, problems } : { ok: true, value: { changeId: changeId!, plan: plan as InstitutionPlanName, kind: kind!, update } };
}

/** How a plan is charged, as a person reads it. */
export function chargeText(r: Pick<AcademicPlanRow, "basis" | "amountCents" | "currency" | "months">): string {
  if (r.basis === "free") return `Free for ${r.months} ${r.months === 1 ? "month" : "months"}`;
  if (r.basis === "quote" || r.amountCents === null) return "By quote";
  const money = new Intl.NumberFormat("en-AU", { style: "currency", currency: r.currency.toUpperCase() }).format(r.amountCents / 100);
  return r.months === 12 ? `${money} a year` : r.months === 1 ? `${money} a month` : `${money} every ${r.months} months`;
}
