import "server-only";

import type { InstitutionPlan } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { monthStart, quotaState, type QuotaState } from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";

/** Numbers about one institution: the console's overview and analytics, NexBoard's detail and health views. */

export interface InstitutionUsage {
  members: QuotaState;
  departments: QuotaState;
  submissions: QuotaState;
  scans: QuotaState;
}

/** This month's use against the plan's limits (submissions and Copyleaks scans are pooled per institution). */
export async function institutionUsage(institutionId: string, plan: InstitutionPlan, now = new Date()): Promise<InstitutionUsage> {
  const PLAN_LIMITS = await planLimits();
  const since = monthStart(now);
  const limits = PLAN_LIMITS[plan];
  const [members, departments, submissions, scans] = await Promise.all([
    prisma.institutionMember.count({ where: { institutionId, removedAt: null } }),
    prisma.department.count({ where: { institutionId } }),
    prisma.article.count({ where: { institutionId, submittedAt: { gte: since } } }),
    prisma.articleReview.count({ where: { article: { institutionId }, createdAt: { gte: since } } }),
  ]);
  return {
    members: quotaState(members, limits.members),
    departments: quotaState(departments, limits.departments),
    submissions: quotaState(submissions, limits.submissionsPerMonth),
    scans: quotaState(scans, limits.scansPerMonth),
  };
}

export interface InstitutionOverview {
  membersByRole: Record<string, number>;
  articles: { published: number; inInstitutionReview: number; inReview: number; draft: number; changesRequested: number; total: number };
  reads: number;
  likes: number;
  industryContacts: number;
  lastActivityAt: string | null;
  checks30d: { passed: number; failed: number; errors: number };
}

export async function institutionOverview(institutionId: string): Promise<InstitutionOverview> {
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [roles, statuses, sums, contacts, lastArticle, lastMember, reviews] = await Promise.all([
    prisma.institutionMember.groupBy({ by: ["role"], where: { institutionId, removedAt: null }, _count: { _all: true } }),
    prisma.article.groupBy({ by: ["status"], where: { institutionId }, _count: { _all: true } }),
    prisma.article.aggregate({ where: { institutionId, status: "published" }, _sum: { viewsCount: true, likesCount: true } }),
    prisma.researchContact.count({ where: { institutionId } }),
    prisma.article.findFirst({ where: { institutionId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    prisma.institutionMember.findFirst({ where: { institutionId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.articleReview.findMany({
      where: { article: { institutionId }, createdAt: { gte: since30 } },
      select: { state: true, passed: true },
    }),
  ]);
  const by = Object.fromEntries(statuses.map((s) => [s.status, s._count._all])) as Record<string, number>;
  const last = [lastArticle?.updatedAt, lastMember?.createdAt].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
  return {
    membersByRole: Object.fromEntries(roles.map((r) => [r.role, r._count._all])),
    articles: {
      published: by.published ?? 0,
      inInstitutionReview: by.institution_review ?? 0,
      inReview: by.in_review ?? 0,
      draft: by.draft ?? 0,
      changesRequested: by.changes_requested ?? 0,
      total: Object.values(by).reduce((a, b) => a + b, 0),
    },
    reads: sums._sum.viewsCount ?? 0,
    likes: sums._sum.likesCount ?? 0,
    industryContacts: contacts,
    lastActivityAt: last?.toISOString() ?? null,
    checks30d: {
      passed: reviews.filter((r) => r.state === "completed" && r.passed === true).length,
      failed: reviews.filter((r) => r.state === "completed" && r.passed === false).length,
      errors: reviews.filter((r) => r.state === "error").length,
    },
  };
}

export interface ArticleStatRow {
  id: string;
  slug: string;
  title: string;
  author: string;
  department: string | null;
  status: string;
  publishedAt: string | null;
  reads: number;
  likes: number;
  contacts: number;
}

/** Every article of the institution, newest first (for the analytics table and its CSV export). */
export async function institutionArticles(institutionId: string, take = 1000): Promise<ArticleStatRow[]> {
  const rows = await prisma.article.findMany({
    where: { institutionId },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take,
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      publishedAt: true,
      viewsCount: true,
      likesCount: true,
      author: { select: { displayName: true } },
      department: { select: { name: true } },
      _count: { select: { researchContacts: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    author: r.author.displayName,
    department: r.department?.name ?? null,
    status: r.status,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    reads: r.viewsCount,
    likes: r.likesCount,
    contacts: r._count.researchContacts,
  }));
}

/** CSV with a header row; every cell quoted, and cells that start like a formula are neutralised for spreadsheets. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    let s = v === null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
