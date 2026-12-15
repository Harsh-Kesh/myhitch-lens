import "server-only";

import type { InstitutionStatus, Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import {
  TRUSTED_AFTER_CLEAN_ARTICLES,
  addMonths,
  isInstitutionPlan,
  isSsoConnection,
  isTrustLevel,
  type InstitutionPlanName,
  type TrustLevelName,
} from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";
import { institutionManagers } from "@/lib/institutions";
import { institutionOverview, institutionUsage } from "@/lib/institutionStats";
import { rorUrl } from "@/lib/ror";

/**
 * What MYHitch NexBoard's Lens Academic module reads and changes about institutions (plan section 2, "MYHitch
 * NexBoard: Lens Academic module"): the list, one institution in detail, the health view, and status, trust, plan,
 * yearly re-check and single sign-on changes.
 */

export const INSTITUTION_STATUSES = ["pending_owner", "active", "suspended", "revoked"] as const;

const LIST_SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  website: true,
  country: true,
  status: true,
  statusNote: true,
  trustLevel: true,
  plan: true,
  planStartedAt: true,
  planEndsAt: true,
  recheckDueAt: true,
  ssoConnection: true,
  requestId: true,
  request: { select: { rorId: true } },
  createdAt: true,
  consortium: { select: { id: true, name: true } },
  domains: { select: { domain: true, verifiedAt: true, studentDomain: true }, orderBy: { createdAt: "asc" } },
  members: {
    where: { role: "owner", removedAt: null },
    select: { user: { select: { id: true, displayName: true, email: true } } },
    orderBy: { createdAt: "asc" },
  },
  _count: { select: { members: { where: { removedAt: null } }, departments: true, articles: true, tickets: { where: { status: { not: "closed" } } } } },
} satisfies Prisma.InstitutionSelect;

type ListRow = Prisma.InstitutionGetPayload<{ select: typeof LIST_SELECT }>;

const iso = (d: Date | null) => d?.toISOString() ?? null;

function listItem(r: ListRow) {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    type: r.type,
    website: r.website,
    country: r.country,
    status: r.status,
    statusNote: r.statusNote,
    trustLevel: r.trustLevel,
    plan: r.plan,
    planStartedAt: iso(r.planStartedAt),
    planEndsAt: iso(r.planEndsAt),
    recheckDueAt: iso(r.recheckDueAt),
    ssoConnection: r.ssoConnection,
    consortium: r.consortium,
    requestId: r.requestId,
    /** The institution's ROR id and record (from its request); null for institutions requested before the ROR list. */
    rorId: r.request?.rorId ?? null,
    rorUrl: r.request?.rorId ? rorUrl(r.request.rorId) : null,
    domains: r.domains.map((d) => ({ domain: d.domain, verified: !!d.verifiedAt, studentDomain: d.studentDomain })),
    owners: r.members.map((m) => ({ id: m.user.id, name: m.user.displayName, email: m.user.email })),
    counts: { members: r._count.members, departments: r._count.departments, articles: r._count.articles, openTickets: r._count.tickets },
    createdAt: r.createdAt.toISOString(),
    profileUrl: `/institutions/${r.slug}`,
  };
}

export async function listInstitutionsForNexboard(status: InstitutionStatus | null) {
  const rows = await prisma.institution.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 1000,
    select: LIST_SELECT,
  });
  return rows.map(listItem);
}

/** Published articles with no NexBoard rejection: how a new institution earns Trusted. */
async function cleanPublished(institutionId: string) {
  return prisma.article.count({
    where: { institutionId, status: "published", NOT: { nexboardReview: { is: { status: "rejected" } } } },
  });
}

export async function institutionDetailForNexboard(id: string) {
  const PLAN_LIMITS = await planLimits();
  const row = await prisma.institution.findUnique({ where: { id }, select: LIST_SELECT });
  if (!row) return null;
  const [overview, usage, departments, clean, invoices, recentArticles] = await Promise.all([
    institutionOverview(id),
    institutionUsage(id, row.plan),
    prisma.department.findMany({ where: { institutionId: id }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { members: true, articles: true } } } }),
    cleanPublished(id),
    prisma.institutionInvoice.findMany({ where: { institutionId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.article.findMany({
      where: { institutionId: id },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, title: true, status: true, myhitchReview: true, publishedAt: true, updatedAt: true, author: { select: { displayName: true } } },
    }),
  ]);
  return {
    ...listItem(row),
    limits: PLAN_LIMITS[row.plan],
    usage,
    overview,
    departments: departments.map((d) => ({ id: d.id, name: d.name, members: d._count.members, articles: d._count.articles })),
    trust: {
      level: row.trustLevel,
      cleanPublished: clean,
      readyForTrusted: row.trustLevel === "new" && clean >= TRUSTED_AFTER_CLEAN_ARTICLES,
      threshold: TRUSTED_AFTER_CLEAN_ARTICLES,
    },
    invoices: invoices.map(invoiceForNexboard),
    recentArticles: recentArticles.map((a) => ({
      id: a.id,
      title: a.title,
      author: a.author.displayName,
      status: a.status,
      myhitchReview: a.myhitchReview,
      publishedAt: iso(a.publishedAt),
      updatedAt: a.updatedAt.toISOString(),
    })),
  };
}

export function invoiceForNexboard(i: {
  id: string;
  description: string;
  amountCents: number;
  currency: string;
  status: string;
  number: string | null;
  hostedUrl: string | null;
  stripeInvoiceId: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  dueAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: i.id,
    description: i.description,
    amountCents: i.amountCents,
    currency: i.currency,
    status: i.status,
    number: i.number,
    hostedUrl: i.hostedUrl,
    stripeInvoiceId: i.stripeInvoiceId,
    periodStart: iso(i.periodStart),
    periodEnd: iso(i.periodEnd),
    dueAt: iso(i.dueAt),
    paidAt: iso(i.paidAt),
    createdAt: i.createdAt.toISOString(),
  };
}

// ── Changes from NexBoard ──────────────────────────────────────────────────────────────────────────────────────────

export interface InstitutionUpdate {
  status?: "active" | "suspended" | "revoked";
  note?: string | null;
  trustLevel?: TrustLevelName;
  plan?: InstitutionPlanName;
  planEndsAt?: string;
  recheckDone?: true;
  ssoConnection?: string | null;
}

/** Checks a NexBoard update body; returns every problem found. */
export function parseInstitutionUpdate(raw: unknown): { ok: true; value: InstitutionUpdate } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, problems: ["The body must be a JSON object."] };
  const b = raw as Record<string, unknown>;
  const allowed = new Set(["status", "note", "trustLevel", "plan", "planEndsAt", "recheckDone", "ssoConnection"]);
  for (const k of Object.keys(b)) if (!allowed.has(k)) problems.push(`"${k}" is not a field this endpoint takes.`);
  const out: InstitutionUpdate = {};
  if ("status" in b) {
    if (b.status === "active" || b.status === "suspended" || b.status === "revoked") out.status = b.status;
    else problems.push('status must be "active", "suspended" or "revoked".');
  }
  if ("note" in b) {
    if (b.note === null) out.note = null;
    else if (typeof b.note === "string" && b.note.length <= 500) out.note = b.note.trim() || null;
    else problems.push("note must be text of at most 500 characters, or null.");
  }
  if ((out.status === "suspended" || out.status === "revoked") && !out.note) problems.push("A suspension or revocation needs a note saying why.");
  if ("trustLevel" in b) {
    if (isTrustLevel(b.trustLevel)) out.trustLevel = b.trustLevel;
    else problems.push('trustLevel must be "new", "trusted" or "partner".');
  }
  if ("plan" in b) {
    if (isInstitutionPlan(b.plan)) out.plan = b.plan;
    else problems.push('plan must be "pilot", "department", "institution" or "consortium".');
  }
  if ("planEndsAt" in b) {
    if (typeof b.planEndsAt === "string" && !Number.isNaN(Date.parse(b.planEndsAt)) && /^\d{4}-\d{2}-\d{2}/.test(b.planEndsAt)) out.planEndsAt = b.planEndsAt;
    else problems.push("planEndsAt must be an ISO date, e.g. 2027-12-31.");
  }
  if ("recheckDone" in b) {
    if (b.recheckDone === true) out.recheckDone = true;
    else problems.push("recheckDone, when given, must be true.");
  }
  if ("ssoConnection" in b) {
    if (b.ssoConnection === null) out.ssoConnection = null;
    else if (isSsoConnection(b.ssoConnection)) out.ssoConnection = b.ssoConnection;
    else problems.push("ssoConnection must be an Auth0 connection name (letters, digits, - and _), or null.");
  }
  if (!problems.length && Object.keys(out).filter((k) => k !== "note").length === 0) problems.push("Nothing to change: send at least one of status, trustLevel, plan, planEndsAt, recheckDone, ssoConnection.");
  return problems.length ? { ok: false, problems } : { ok: true, value: out };
}

const STATUS_TEXT: Record<"active" | "suspended" | "revoked", string> = {
  active: "is active again on Lens Academic",
  suspended: "is suspended on Lens Academic: new members can't join and articles can't be submitted through it",
  revoked: "no longer has Lens Academic: joining and publishing have stopped; published articles stay up",
};

export type UpdateOutcome = { ok: true } | { ok: false; status: number; error: string };

export async function updateInstitution(id: string, u: InstitutionUpdate): Promise<UpdateOutcome> {
  const PLAN_LIMITS = await planLimits();
  const inst = await prisma.institution.findUnique({ where: { id }, select: { id: true, name: true, status: true, plan: true, planStartedAt: true, recheckDueAt: true } });
  if (!inst) return { ok: false, status: 404, error: "Institution not found." };

  const data: Prisma.InstitutionUpdateInput = {};
  const notes: string[] = [];
  if (u.status) {
    let next: InstitutionStatus = u.status;
    if (u.status === "active") {
      const owners = await prisma.institutionMember.count({ where: { institutionId: id, role: "owner", removedAt: null } });
      if (!owners) next = "pending_owner"; // no owner yet: it waits for the Owner invitation to be accepted
    }
    if (next !== inst.status) {
      data.status = next;
      data.statusNote = next === "active" || next === "pending_owner" ? null : (u.note ?? null);
      if (next !== "pending_owner") notes.push(`${inst.name} ${STATUS_TEXT[next as "active" | "suspended" | "revoked"]}.${u.note ? ` ${u.note}` : ""}`);
    }
  }
  if (u.trustLevel) data.trustLevel = u.trustLevel;
  if (u.plan || u.planEndsAt) {
    const plan = u.plan ?? inst.plan;
    const now = new Date();
    const planChanges = Boolean(u.plan && u.plan !== inst.plan);
    data.plan = plan;
    // A new plan starts now. Only moving the end date (an extension) keeps the plan's start.
    data.planStartedAt = planChanges || !inst.planStartedAt ? now : inst.planStartedAt;
    data.planEndsAt = u.planEndsAt ? new Date(u.planEndsAt) : addMonths(now, PLAN_LIMITS[plan].months);
    notes.push(
      planChanges || !u.planEndsAt
        ? `${inst.name} is now on the ${PLAN_LIMITS[plan].label} plan on Lens Academic.`
        : `${inst.name}'s ${PLAN_LIMITS[plan].label} plan on Lens Academic now runs until ${new Date(u.planEndsAt).toISOString().slice(0, 10)}.`,
    );
  }
  if (u.recheckDone) data.recheckDueAt = addMonths(new Date(), 12);
  if (u.ssoConnection !== undefined) data.ssoConnection = u.ssoConnection;

  const managers = notes.length ? await institutionManagers(id) : [];
  // The change and the notifications about it are saved together.
  await prisma.$transaction([
    ...(Object.keys(data).length ? [prisma.institution.update({ where: { id }, data })] : []),
    ...(managers.length ? [prisma.notification.createMany({ data: managers.flatMap((userId) => notes.map((text) => ({ userId, type: "system", text }))) })] : []),
  ]);
  return { ok: true };
}

// ── Health (plan rule 6: watch health, not every action) ───────────────────────────────────────────────────────────

export type HealthFlag =
  | "owner_not_accepted"
  | "no_verified_domain"
  | "inactive"
  | "failing_checks"
  | "quota_near_limit"
  | "renewal_due"
  | "recheck_due"
  | "open_tickets"
  | "ready_for_trusted";

export async function institutionHealth(now = new Date()) {
  const rows = await prisma.institution.findMany({
    where: { status: { in: ["pending_owner", "active", "suspended"] } },
    select: {
      id: true,
      name: true,
      status: true,
      plan: true,
      trustLevel: true,
      planEndsAt: true,
      recheckDueAt: true,
      createdAt: true,
      domains: { where: { verifiedAt: { not: null } }, select: { id: true } },
      _count: { select: { tickets: { where: { status: "open" } } } },
    },
    take: 1000,
  });
  const soon = new Date(now.getTime() + 30 * 86_400_000);
  // Each institution takes about a dozen queries: run five institutions at a time instead of one after another.
  const load = (r: (typeof rows)[number]) =>
    Promise.all([institutionOverview(r.id), institutionUsage(r.id, r.plan, now), r.trustLevel === "new" ? cleanPublished(r.id) : Promise.resolve(0)]);
  const loaded: Awaited<ReturnType<typeof load>>[] = [];
  for (let i = 0; i < rows.length; i += 5) loaded.push(...(await Promise.all(rows.slice(i, i + 5).map(load))));
  const out = [];
  for (const [index, r] of rows.entries()) {
    const [overview, usage, clean] = loaded[index];
    const flags: HealthFlag[] = [];
    if (r.status === "pending_owner" && now.getTime() - r.createdAt.getTime() > 7 * 86_400_000) flags.push("owner_not_accepted");
    if (r.status === "active" && r.domains.length === 0) flags.push("no_verified_domain");
    if (r.status === "active" && (!overview.lastActivityAt || now.getTime() - Date.parse(overview.lastActivityAt) > 30 * 86_400_000)) flags.push("inactive");
    const checks = overview.checks30d;
    const bad = checks.failed + checks.errors;
    if (bad >= 3 && bad / Math.max(1, bad + checks.passed) >= 0.3) flags.push("failing_checks");
    if (usage.submissions.near || usage.scans.near || usage.members.near) flags.push("quota_near_limit");
    if (r.status === "active" && r.planEndsAt && r.planEndsAt <= soon) flags.push("renewal_due");
    if (r.recheckDueAt && r.recheckDueAt <= soon) flags.push("recheck_due");
    if (r._count.tickets > 0) flags.push("open_tickets");
    if (r.trustLevel === "new" && clean >= TRUSTED_AFTER_CLEAN_ARTICLES) flags.push("ready_for_trusted");
    out.push({
      id: r.id,
      name: r.name,
      status: r.status,
      plan: r.plan,
      trustLevel: r.trustLevel,
      flags,
      activeMembers: Object.values(overview.membersByRole).reduce((a, b) => a + b, 0),
      submissionsThisMonth: usage.submissions.used,
      scansThisMonth: usage.scans.used,
      checks30d: checks,
      lastActivityAt: overview.lastActivityAt,
      planEndsAt: iso(r.planEndsAt),
      recheckDueAt: iso(r.recheckDueAt),
      openTickets: r._count.tickets,
    });
  }
  // the ones that need attention first
  return out.sort((a, b) => b.flags.length - a.flags.length || a.name.localeCompare(b.name));
}
