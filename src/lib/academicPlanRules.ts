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

// ---------------------------------------------------------------------------------------------------------------
// The standard's plan_change_v1 (platform data standard, "Plans, prices and fees"): { changeId, itemId, action,
// changes, effectiveFrom, existingCustomers }. NexBoard's older Lens body ({ kind, proposed }, above) keeps working.

/** The fields of an academic plan NexBoard can change by itself (plans_v1 names; limits.<name> for a limit). */
export const ACADEMIC_SWITCHABLE = [
  "name", "description", "features", "basis", "amountCents", "interval", "status",
  "limits.members", "limits.departments", "limits.submissionsPerMonth", "limits.scansPerMonth", "limits.months",
  "limits.analyticsExport", "limits.profilePage", "limits.support",
];

/** Every plans_v1 item field: one of these that is not switchable is "not_switchable", anything else "unknown_field". */
export const ITEM_FIELDS = [
  "id", "kind", "name", "description", "country", "currency", "basis", "interval", "amountCents", "rateBp", "unit", "minCents", "maxCents",
  "tax", "trialDays", "features", "limits", "effectiveFrom", "status", "termsUrl", "soldVia", "storeProductIds", "stripe",
];

export type StandardAction = "update" | "add" | "retire";
export interface StandardChange {
  changeId: string;
  itemId: string;
  action: StandardAction;
  changes: Record<string, unknown>;
  effectiveFrom: string | null;
  existingCustomers: "keep" | "move_at_renewal";
}

/** The standard body, or the sentence for a 400 when it is not a change at all. */
export function parseStandardChange(raw: unknown): { ok: true; value: StandardChange } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The body must be a JSON object." };
  const b = raw as Record<string, unknown>;
  if (typeof b.changeId !== "string" || !/^[A-Za-z0-9_.:-]{1,100}$/.test(b.changeId)) return { ok: false, error: "changeId must be 1 to 100 letters, digits, _ . : or -." };
  if (typeof b.itemId !== "string" || !b.itemId || b.itemId.length > 100) return { ok: false, error: "itemId is required." };
  const action = b.action ?? "update";
  if (action !== "update" && action !== "add" && action !== "retire") return { ok: false, error: "action must be update, add or retire." };
  const changes = b.changes ?? {};
  if (typeof changes !== "object" || changes === null || Array.isArray(changes)) return { ok: false, error: "changes must be an object." };
  if (action === "update" && !Object.keys(changes).length) return { ok: false, error: "An update needs at least one field in changes." };
  const at = b.effectiveFrom ?? null;
  if (at !== null && (typeof at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(at) || Number.isNaN(Date.parse(at)))) return { ok: false, error: "effectiveFrom must be an ISO time." };
  const existing = b.existingCustomers ?? "keep";
  if (existing !== "keep" && existing !== "move_at_renewal") return { ok: false, error: "existingCustomers must be keep or move_at_renewal." };
  return {
    ok: true,
    value: { changeId: b.changeId, itemId: b.itemId, action, changes: changes as Record<string, unknown>, effectiveFrom: at === null ? null : new Date(at).toISOString(), existingCustomers: existing },
  };
}

export type Refusal = { code: "unknown_item" | "unknown_field" | "invalid_value" | "not_active" | "not_switchable" | "needs_development" | "needs_store_product"; reason: string };

const isCount = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 9_999_999);

/**
 * What an approved standard change sets on one academic plan (its current row), or why it is refused. Pure: the same
 * change on the same row always gives the same answer.
 */
export function standardUpdate(row: AcademicPlanRow, c: Pick<StandardChange, "action" | "changes">): { ok: true; update: Partial<AcademicPlanRow> } | { ok: false; refusal: Refusal } {
  const no = (code: Refusal["code"], reason: string) => ({ ok: false as const, refusal: { code, reason } });
  if (c.action === "add") return no("needs_development", "A new Lens Academic plan needs a change to Lens's code (the plan list is fixed).");
  if (c.action === "retire") return { ok: true, update: { retired: true } };

  const u: Partial<AcademicPlanRow> = {};
  for (const [field, v] of Object.entries(c.changes)) {
    if (!ACADEMIC_SWITCHABLE.includes(field)) {
      const known = ITEM_FIELDS.includes(field) || field.startsWith("limits.");
      return no(known ? "not_switchable" : "unknown_field", known ? `Lens Academic can't change ${field} by itself.` : `${field} is not a plans_v1 field.`);
    }
    const bad = (why: string) => no("invalid_value", `${field} ${why}`);
    switch (field) {
      case "name":
        if (typeof v !== "string" || !v.trim() || v.trim().length > 60) return bad("must be 1 to 60 characters.");
        u.label = v.trim();
        break;
      case "description":
        if (typeof v !== "string" || !v.trim() || v.trim().length > 500) return bad("must be 1 to 500 characters.");
        u.summary = v.trim();
        break;
      case "features": {
        const f = parseFeatureLines(v);
        if (!f.ok) return bad(f.problems.join(" "));
        Object.assign(u, f.value);
        break;
      }
      case "basis":
        if (v !== "free" && v !== "quote" && v !== "period") return bad('must be "period", "free" or "quote".');
        u.basis = v;
        break;
      case "amountCents":
        if (v !== null && !(Number.isInteger(v) && (v as number) >= 100 && (v as number) <= 100_000_000)) return bad("must be a whole number from 100 to 100000000, or null.");
        u.amountCents = v as number | null;
        break;
      case "interval":
        if (v !== "month" && v !== "year") return bad('must be "month" or "year".');
        u.months = v === "year" ? 12 : 1;
        break;
      case "status":
        if (v !== "active" && v !== "legacy") return bad('must be "active" or "legacy".');
        u.retired = v === "legacy";
        break;
      case "limits.months":
        if (!(Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 60)) return bad("must be a whole number from 1 to 60.");
        u.months = v as number;
        break;
      case "limits.analyticsExport":
      case "limits.profilePage":
        if (typeof v !== "boolean") return bad("must be true or false.");
        u[field === "limits.analyticsExport" ? "analyticsExport" : "profilePage"] = v;
        break;
      case "limits.support":
        if (v !== "help_centre" && v !== "tickets" && v !== "account_manager") return bad("must be help_centre, tickets or account_manager.");
        u.support = v;
        break;
      default:
        if (!isCount(v)) return bad("must be a whole number, or null for no limit.");
        u[field.slice("limits.".length) as CountKey] = v as number | null;
    }
  }
  const after = { ...row, ...u };
  if (after.basis === "period") {
    if (after.amountCents === null) return no("invalid_value", "A plan charged by period needs amountCents.");
    if (after.months !== 1 && after.months !== 12) return no("invalid_value", "A plan charged by period is charged a month or a year (interval).");
  } else if (u.amountCents != null) {
    return no("invalid_value", `A ${after.basis} plan has no amountCents.`);
  } else if (after.amountCents !== null) {
    u.amountCents = null;
  }
  return { ok: true, update: u };
}
