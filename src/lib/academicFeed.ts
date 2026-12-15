import "server-only";

import type { ArticleStatus } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { NOT_REJECTED } from "@/lib/nexboardFilter";

/** The Lens Academic feed and the author's Academic tab (plan section 2, "Lens app"). */

export interface AcademicFeedItem {
  id: string;
  title: string;
  summary: string;
  contentType: string;
  author: string;
  institutionName: string;
  institutionSlug: string;
  department: string | null;
  publishedAt: string | null;
  reads: number;
  likes: number;
  doi: string | null;
}

/** Published articles from every institution, newest first. `institutionSlug` narrows it to one. */
export async function academicFeed(opts: { institutionSlug?: string | null; take?: number } = {}): Promise<AcademicFeedItem[]> {
  const rows = await prisma.article.findMany({
    where: {
      status: "published",
      institutionId: { not: null },
      ...NOT_REJECTED,
      ...(opts.institutionSlug ? { institution: { slug: opts.institutionSlug } } : {}),
    },
    orderBy: { publishedAt: "desc" },
    take: opts.take ?? 60,
    select: {
      id: true,
      title: true,
      summary: true,
      contentType: true,
      publishedAt: true,
      viewsCount: true,
      likesCount: true,
      doi: true,
      author: { select: { displayName: true } },
      institution: { select: { name: true, slug: true } },
      department: { select: { name: true } },
    },
  });
  return rows
    .filter((r) => r.institution)
    .map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary,
      contentType: r.contentType,
      author: r.author.displayName,
      institutionName: r.institution!.name,
      institutionSlug: r.institution!.slug,
      department: r.department?.name ?? null,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      reads: r.viewsCount,
      likes: r.likesCount,
      doi: r.doi,
    }));
}

/** Institutions with published articles, for the feed's filter. */
export async function feedInstitutions(): Promise<{ slug: string; name: string }[]> {
  return prisma.institution.findMany({
    where: { status: { in: ["active", "suspended", "revoked"] }, articles: { some: { status: "published" } } },
    orderBy: { name: "asc" },
    select: { slug: true, name: true },
  });
}

const STATUS_TEXT: Partial<Record<ArticleStatus, string>> = {
  draft: "Draft",
  institution_review: "With your institution's editors",
  in_review: "In Lens checks and editorial",
  changes_requested: "Changes requested",
  approved: "Approved: publish it from Submit Article",
  scheduled: "Scheduled",
  published: "Published",
  rejected: "Not accepted",
};

export interface MyAcademicArticle {
  id: string;
  title: string;
  status: string;
  statusText: string;
  institutionName: string;
  department: string | null;
  reviewNote: string | null;
  updatedAt: string;
  reads: number;
  likes: number;
  contacts: number;
}

/** The author's articles submitted through an institution, and their impact. */
export async function myAcademicArticles(userId: string): Promise<MyAcademicArticle[]> {
  const rows = await prisma.article.findMany({
    where: { authorId: userId, institutionId: { not: null } },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: {
      id: true,
      title: true,
      status: true,
      updatedAt: true,
      viewsCount: true,
      likesCount: true,
      institutionReviewNote: true,
      institution: { select: { name: true } },
      department: { select: { name: true } },
      _count: { select: { researchContacts: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title || "Untitled",
    status: r.status,
    statusText: STATUS_TEXT[r.status] ?? r.status,
    institutionName: r.institution?.name ?? "",
    department: r.department?.name ?? null,
    reviewNote: r.status === "changes_requested" ? r.institutionReviewNote : null,
    updatedAt: r.updatedAt.toISOString(),
    reads: r.viewsCount,
    likes: r.likesCount,
    contacts: r._count.researchContacts,
  }));
}
