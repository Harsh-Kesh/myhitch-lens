import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import {
  QUOTA_ALERT_PERCENT,
  canReviewArticle,
  institutionOpen,
  monthKey,
  myhitchReviewFor,
  needsInstitutionReview,
  type MyhitchReview,
} from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";
import { institutionManagers, resolveMembership, type Membership } from "@/lib/institutions";
import { institutionUsage } from "@/lib/institutionStats";

/**
 * How an academic article is published (plan section 3): write → the university's own review (when its rules ask for
 * it) → Lens's automatic checks → MYHitch editorial, as much as the institution's trust level needs → published.
 */

export interface AcademicChoice {
  institutionName: string;
  /** false while the institution is suspended or waiting for its owner: nothing can be submitted through it */
  open: boolean;
  /** true when this author's articles go to a department editor first */
  needsReview: boolean;
  /** Students publish only through their university: the choice is fixed on. */
  required: boolean;
  departments: { id: string; name: string }[];
  departmentId: string | null;
}

/** What the submit screen offers a member: publishing through their institution, and into which department. */
export async function academicChoiceFor(userId: string): Promise<AcademicChoice | null> {
  const m = await resolveMembership(userId);
  if (!m) return null;
  const departments = await prisma.department.findMany({ where: { institutionId: m.institution.id }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return {
    institutionName: m.institution.name,
    open: institutionOpen(m.institution.status),
    needsReview: needsInstitutionReview(m.role, m.institution),
    required: m.role === "student",
    departments,
    departmentId: m.departmentId,
  };
}

export type AcademicPlan =
  | { error: string }
  | {
      data: Pick<Prisma.ArticleUncheckedUpdateInput, "institutionId" | "departmentId" | "academicOnly" | "myhitchReview" | "institutionReviewNote">;
      /** true: the article waits for the university's review (status institution_review) before Lens's checks */
      institutionReview: boolean;
      institutionId: string | null;
    };

/**
 * What submitting does to the article's academic fields. `choice` null: not through an institution (fields cleared).
 * Otherwise the author must be a member of an active institution with allowance left this month.
 */
export async function planAcademicSubmission(
  userId: string,
  article: { submittedAt: Date | null },
  choice: { departmentId: string | null } | null | undefined,
): Promise<AcademicPlan> {
  const m = await resolveMembership(userId);
  // A university's students publish through it: their submissions are managed from the university's account.
  if (!choice && m?.role === "student") choice = { departmentId: null };
  if (!choice) {
    return { data: { institutionId: null, departmentId: null, academicOnly: false, myhitchReview: null }, institutionReview: false, institutionId: null };
  }
  if (!m) return { error: "You're not a member of an institution on Lens Academic, so this can't be published through one." };
  const inst = m.institution;
  if (!institutionOpen(inst.status)) {
    return {
      error:
        m.role === "student"
          ? `${inst.name} isn't accepting submissions on Lens Academic right now. Students publish through their university, so this has to wait until it reopens.`
          : `${inst.name} isn't accepting submissions on Lens Academic right now.`,
    };
  }

  const departmentId = choice.departmentId ?? m.departmentId;
  if (departmentId && !(await prisma.department.findFirst({ where: { id: departmentId, institutionId: inst.id }, select: { id: true } }))) {
    return { error: "Choose one of your institution's departments." };
  }

  const usage = await institutionUsage(inst.id, inst.plan);
  if (article.submittedAt === null && usage.submissions.full) {
    return { error: `${inst.name} has used all ${usage.submissions.limit} submissions its plan includes this month. Its admins can contact MYHitch to change plan.` };
  }
  if (usage.scans.full) {
    return { error: `${inst.name} has used all ${usage.scans.limit} originality scans its plan includes this month. Its admins can contact MYHitch to change plan.` };
  }

  return {
    data: { institutionId: inst.id, departmentId, academicOnly: !inst.showOnPublicLens, myhitchReview: null, institutionReviewNote: null },
    institutionReview: needsInstitutionReview(m.role, inst),
    institutionId: inst.id,
  };
}

/** Tells the people who may review it that an article is waiting: the department's editors, else owners and admins. */
export async function notifyInstitutionReviewers(articleId: string) {
  const a = await prisma.article.findUnique({ where: { id: articleId }, select: { title: true, authorId: true, institutionId: true, departmentId: true } });
  if (!a?.institutionId) return;
  const members = await prisma.institutionMember.findMany({
    where: { institutionId: a.institutionId, removedAt: null, role: { in: ["owner", "admin", "editor"] } },
    select: { userId: true, role: true, departmentId: true },
  });
  const editors = members.filter((r) => canReviewArticle(r, a) && r.role === "editor");
  const to = (editors.length ? editors : members.filter((r) => canReviewArticle(r, a))).map((r) => r.userId);
  if (to.length) {
    await prisma.notification.createMany({
      data: [...new Set(to)].map((userId) => ({ userId, type: "system", text: `“${a.title}” is waiting for your review in the Institution Console.` })),
    });
  }
}

/**
 * Plan rule 5: alerts at 80% of a monthly allowance, once a month per allowance, to the owners and admins.
 * Call after a submission or a scan.
 */
export async function checkQuotaAlerts(institutionId: string, now = new Date()) {
  const PLAN_LIMITS = await planLimits();
  const inst = await prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true, plan: true, alertsSent: true } });
  if (!inst) return;
  const usage = await institutionUsage(institutionId, inst.plan, now);
  const sent = (inst.alertsSent && typeof inst.alertsSent === "object" && !Array.isArray(inst.alertsSent) ? inst.alertsSent : {}) as Record<string, string>;
  const month = monthKey(now);
  const due: string[] = [];
  for (const [key, label] of [["submissions", "submissions"], ["scans", "originality scans"], ["members", "member places"]] as const) {
    const q = usage[key];
    if (!q.near) continue;
    const level = q.full ? "100" : String(QUOTA_ALERT_PERCENT);
    const mark = `${key}:${month}:${level}`;
    if (sent[mark]) continue;
    sent[mark] = now.toISOString();
    due.push(
      q.full
        ? `${inst.name} has used all ${q.limit} ${label} its ${PLAN_LIMITS[inst.plan].label} plan includes${key === "members" ? "" : " this month"}.`
        : `${inst.name} has used ${q.used} of ${q.limit} ${label}${key === "members" ? "" : " this month"} (${q.percent}%).`,
    );
  }
  if (!due.length) return;
  // keep only this month's marks
  const kept = Object.fromEntries(Object.entries(sent).filter(([k]) => k.includes(`:${month}:`)));
  await prisma.institution.update({ where: { id: institutionId }, data: { alertsSent: kept } });
  const managers = await institutionManagers(institutionId);
  if (managers.length) await prisma.notification.createMany({ data: managers.flatMap((userId) => due.map((text) => ({ userId, type: "system", text }))) });
}

// ── The university's review (Institution Console → Review queue) ───────────────────────────────────────────────────

export interface InstitutionReviewItem {
  id: string;
  title: string;
  summary: string;
  author: string;
  authorRole: string | null;
  department: string | null;
  contentType: string;
  submittedAt: string | null;
  updatedAt: string;
}

export async function institutionReviewQueue(m: Membership): Promise<InstitutionReviewItem[]> {
  const rows = await prisma.article.findMany({
    where: { institutionId: m.institution.id, status: "institution_review" },
    orderBy: { updatedAt: "asc" },
    take: 500,
    select: {
      id: true,
      title: true,
      summary: true,
      contentType: true,
      submittedAt: true,
      updatedAt: true,
      authorId: true,
      departmentId: true,
      author: { select: { displayName: true, institutionMemberships: { where: { institutionId: m.institution.id }, select: { role: true } } } },
      department: { select: { name: true } },
    },
  });
  return rows
    .filter((a) => canReviewArticle({ userId: m.userId, role: m.role, departmentId: m.departmentId }, a))
    .map((a) => ({
      id: a.id,
      title: a.title,
      summary: a.summary,
      author: a.author.displayName,
      authorRole: a.author.institutionMemberships[0]?.role ?? null,
      department: a.department?.name ?? null,
      contentType: a.contentType,
      submittedAt: a.submittedAt?.toISOString() ?? null,
      updatedAt: a.updatedAt.toISOString(),
    }));
}

export type ReviewOutcome = { ok: true; startChecks: boolean } | { ok: false; error: string; status: number };

/**
 * A department editor's (or an admin's) decision. "approve" sends it on to Lens's automatic checks (the caller starts
 * them); "changes" returns it to the author with the note. Only while it is still waiting, and never on one's own article.
 */
export async function decideInstitutionReview(
  m: Membership,
  articleId: string,
  decision: "approve" | "changes",
  rawNote: string,
): Promise<ReviewOutcome> {
  const a = await prisma.article.findUnique({
    where: { id: articleId },
    select: { id: true, title: true, status: true, authorId: true, institutionId: true, departmentId: true },
  });
  if (!a || a.institutionId !== m.institution.id) return { ok: false, error: "Article not found.", status: 404 };
  if (!canReviewArticle({ userId: m.userId, role: m.role, departmentId: m.departmentId }, a)) {
    return { ok: false, error: "You can't review this article.", status: 403 };
  }
  const note = rawNote.trim().slice(0, 2000);
  if (decision === "changes" && note.length < 5) return { ok: false, error: "Say what the author should change.", status: 400 };
  const now = new Date();
  const reviewer = await prisma.user.findUnique({ where: { id: m.userId }, select: { displayName: true } });

  const claimed = await prisma.article.updateMany({
    where: { id: a.id, status: "institution_review" },
    data: {
      status: decision === "approve" ? "in_review" : "changes_requested",
      institutionReviewedById: m.userId,
      institutionReviewedAt: now,
      institutionReviewNote: note || null,
    },
  });
  if (!claimed.count) return { ok: false, error: "This article was already decided.", status: 409 };

  await prisma.$transaction([
    ...(decision === "changes"
      ? [prisma.revision.create({ data: { articleId: a.id, note: `[${m.institution.name}] ${reviewer?.displayName ?? "Your editor"} asked for changes: ${note}` } })]
      : []),
    prisma.notification.create({
      data: {
        userId: a.authorId,
        type: decision === "approve" ? "system" : "revision",
        text:
          decision === "approve"
            ? `${m.institution.name} approved “${a.title}”. It's now going through Lens's automatic checks.`
            : `${m.institution.name} asked for changes to “${a.title}”: ${note}`,
      },
    }),
  ]);
  return { ok: true, startChecks: decision === "approve" };
}

// ── After the automatic checks pass: how much MYHitch editorial reviews it ─────────────────────────────────────────

/**
 * Decides MYHitch editorial's share for an academic article whose checks just passed (plan section 3). Returns null for
 * other articles. "full": it waits for a MYHitch editor (stays in_review); "skipped" / "audit": approved like any
 * article that passed, "audit" ones are sampled monthly by NexBoard.
 */
export async function myhitchReviewOnPass(articleId: string): Promise<MyhitchReview | null> {
  const a = await prisma.article.findUnique({ where: { id: articleId }, select: { institutionId: true, institution: { select: { trustLevel: true } } } });
  if (!a?.institutionId || !a.institution) return null;
  const before = await prisma.article.count({ where: { institutionId: a.institutionId, myhitchReview: { not: null }, id: { not: articleId } } });
  return myhitchReviewFor(a.institution.trustLevel, before + 1);
}
