import "server-only";

import { prisma } from "@/lib/prisma";
import { INSTITUTION_PLANS, type InstitutionPlanName, type PlanLimits } from "@/lib/institutionRules";
import { ACADEMIC_ITEM_PREFIX, chargeText, defaultRow, featureLines, limitsOf, type AcademicPlanRow, type PlanChange } from "@/lib/academicPlanRules";
import { PLANS, PLAN_CODES, EXTRA_SEAT_MONTHLY_CENTS } from "@/lib/plans";

/**
 * Lens Academic plans from the database (NexBoard plan 13zz18). NexBoard's Commercial section changes them; every
 * place that used PLAN_LIMITS reads planLimits() instead. A plan without a row uses the defaults in institutionRules.ts.
 */

// ponytail: a 30-second in-process cache; a change applied on another replica shows here within 30 seconds.
let cached: { at: number; rows: Record<InstitutionPlanName, AcademicPlanRow> } | null = null;
const TTL_MS = 30_000;

export async function academicPlanRows(): Promise<Record<InstitutionPlanName, AcademicPlanRow>> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.rows;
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

/** The catalogue version: how many changes NexBoard has applied. It only goes up. */
const catalogueVersion = () => prisma.academicPlanChange.count();

/** GET /api/nexboard/plans (contract plans_v1): the academic plans, changeable, and Lens's own plans, read only. */
export async function plansCatalogue() {
  const [rows, version] = await Promise.all([academicPlanRows(), catalogueVersion()]);
  const academic = INSTITUTION_PLANS.map((p) => {
    const r = rows[p];
    return {
      id: `${ACADEMIC_ITEM_PREFIX}${p}`,
      group: "lens_academic",
      name: r.label,
      description: r.summary,
      charge: chargeText(r),
      basis: r.basis,
      amountCents: r.amountCents,
      currency: r.currency.toUpperCase(),
      interval: r.basis === "period" ? (r.months === 1 ? "month" : "year") : null,
      months: r.months,
      gstIncluded: null,
      trialDays: null,
      features: featureLines(r),
      retired: r.retired,
      stripePriceId: null,
      changeable: true,
    };
  });
  const lens = PLAN_CODES.map((code) => {
    const p = PLANS[code];
    return {
      id: `lens:${code}`,
      group: "lens",
      name: p.name,
      description: null,
      charge: p.monthlyCents === null ? "Free" : `A$${(p.monthlyCents / 100).toFixed(2)} a month or A$${((p.yearlyCents ?? 0) / 100).toFixed(2)} a year`,
      basis: p.monthlyCents === null ? "free" : "period",
      amountCents: p.monthlyCents,
      yearlyCents: p.yearlyCents,
      currency: "AUD",
      interval: p.monthlyCents === null ? null : "month",
      gstIncluded: null,
      trialDays: null,
      features: [],
      retired: false,
      stripePriceId: null,
      changeable: false,
      notChangeableBecause: "Prices are held in Stripe; changing them through NexBoard is not built yet.",
    };
  });
  return {
    version,
    items: [...academic, ...lens],
    fees: [{ id: "lens:extra_seat", name: "Extra team seat", amountCents: EXTRA_SEAT_MONTHLY_CENTS, interval: "month", currency: "AUD", changeable: false }],
  };
}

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
  return { ok: true, version: await catalogueVersion(), repeated };
}
