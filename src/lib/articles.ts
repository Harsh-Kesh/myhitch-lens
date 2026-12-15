import "server-only";

import { canDeleteComment, COMMENTS_SHOWN } from "@/lib/comments";
import { priorityAuthorIds } from "@/lib/entitlements";
import { notCompanyArticle } from "@/lib/companyArticles";
import { prisma } from "@/lib/prisma";
import { NOT_REJECTED, ON_PUBLIC_LENS } from "@/lib/nexboardFilter";
import type { LegalAcceptance, LegalReview, ReviewLegalSummary } from "@/lib/legalReviewTypes";
import { cleanSeo, type SeoMetadata } from "@/lib/seoMetadata";
import type { FeedArticle } from "@/lib/types";
import { readingOf } from "@/lib/articleBlocks";
import { readingMinutes } from "@/lib/articleTemplates";
import type { TemplateView } from "@/lib/templateDocument";
import { templateViewFor, templateViewsFor, viewKey } from "@/lib/templates";
import { affiliationOf } from "@/lib/institutions";

/** Read the minutes-to-read we stored on the article's aiScores blob. */
function readTimeOf(aiScores: unknown): string {
  const min =
    aiScores && typeof aiScores === "object" && "readTimeMin" in aiScores
      ? Number((aiScores as { readTimeMin: unknown }).readTimeMin)
      : NaN;
  return `${Number.isFinite(min) && min > 0 ? min : 5} min read`;
}

/**
 * Published, publicly-visible articles for the Explore feed, newest first.
 * Content is intentionally not selected — the feed only needs summaries.
 */
export const EXPLORE_PAGE_SIZE = 24;

export interface ExploreQuery {
  /** Words to find in the title, summary or author's name. */
  q?: string;
  /** A category name, or "All". */
  category?: string;
  verifiedOnly?: boolean;
  /** 1-based. */
  page?: number;
}

/** Published public articles, newest first, searched and paged in the database (Explore). */
export async function listPublishedArticles(query: ExploreQuery = {}): Promise<{ articles: FeedArticle[]; total: number; page: number; pageSize: number }> {
  const q = (query.q ?? "").trim().slice(0, 100);
  const category = query.category && query.category !== "All" ? query.category.slice(0, 100) : null;
  const page = Math.max(1, Math.min(Math.trunc(query.page ?? 1) || 1, 500));
  const where = {
    status: "published" as const,
    lane: { in: ["public" as const, "hybrid" as const] },
    ...NOT_REJECTED,
    ...ON_PUBLIC_LENS,
    ...(category ? { category: { name: { equals: category, mode: "insensitive" as const } } } : {}),
    ...(query.verifiedOnly ? { author: { isVerified: true } } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" as const } },
            { summary: { contains: q, mode: "insensitive" as const } },
            { author: { displayName: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([prisma.article.findMany({
    where,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * EXPLORE_PAGE_SIZE,
    take: EXPLORE_PAGE_SIZE,
    select: {
      id: true,
      slug: true,
      title: true,
      summary: true,
      contentType: true,
      verified: true,
      likesCount: true,
      aiScores: true,
      category: { select: { name: true } },
      author: { select: { displayName: true, isVerified: true } },
    },
  }), prisma.article.count({ where })]);

  const articles = rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    category: row.category.name,
    type: row.contentType,
    author: row.author.displayName,
    verified: row.verified,
    authorVerified: row.author.isVerified,
    likes: row.likesCount,
    readTime: readTimeOf(row.aiScores),
  }));
  return { articles, total, page, pageSize: EXPLORE_PAGE_SIZE };
}

const TIER_LABEL: Record<string, string> = {
  bronze: "Bronze Contributor",
  silver: "Silver Contributor",
  gold: "Gold Contributor",
};

export interface ReviewQueueItem {
  id: string;
  title: string;
  author: string;
  authorRank: string;
  authorVerified: boolean;
  license: string;
  category: string;
  type: string;
  /** ISO timestamp (UTC); formatted to the viewer's local time in the client. */
  submittedAt: string;
  /**
   * The newest finished originality review (Copyleaks plagiarism + AI-content check), or null when none has
   * finished: not configured, still running, or failed. Editors never see invented numbers.
   */
  originality: ReviewOriginality | null;
  content: string;
  /** Author's chosen destination — gates whether "Approve & Publish" applies. */
  destination: "main_app" | "exchange_hub";
  /** standalone = its own article page, never placed in the magazine. */
  format: "magazine" | "standalone";
  /** Standalone: the excerpt (shown as the subtitle), template and language, for the editor's preview. */
  summary: string;
  template: string | null;
  /** The template version it started from (empty with a template means 1), and that version's look. */
  templateVersion: number | null;
  templateView: TemplateView | null;
  language: string;
  /** The author's plan includes priority editorial review: shown first in the queue. */
  priority: boolean;
  /** The legal and compliance check and the author's acceptance of the terms; null for older submissions. */
  legal: ReviewLegalSummary | null;
}

/** The legal review and acceptance saved in an article's aiScores blob, if present. */
function readLegal(aiScores: unknown): ReviewLegalSummary | null {
  if (!aiScores || typeof aiScores !== "object") return null;
  const blob = aiScores as { legalReview?: Partial<LegalReview> | null; legalAcceptance?: Partial<LegalAcceptance> | null };
  const review = blob.legalReview;
  if (!review || !Array.isArray(review.checks) || typeof review.available !== "boolean") return null;
  const a = blob.legalAcceptance;
  return {
    review: review as LegalReview,
    acceptance:
      a && typeof a.termsVersion === "string" && typeof a.acceptedAt === "string"
        ? { termsVersion: a.termsVersion, acceptedAt: a.acceptedAt }
        : null,
  };
}

export interface ReviewOriginality {
  /** pending = sent and waiting; error = it couldn't run; completed = scored. */
  state: "pending" | "completed" | "error";
  plagiarismPercent: number | null;
  /** Null when the AI-content detector couldn't run. */
  aiPercent: number | null;
  plagiarismPassed: boolean | null;
  aiPassed: boolean | null;
  passed: boolean | null;
}

/**
 * Articles awaiting editorial review (status = in_review), newest first.
 * Excludes company-authored articles — those are reviewed by their own
 * company's editor sub-account (see listCompanyReviewQueue in
 * src/app/(portal)/company/actions.ts), never by platform staff.
 */
/** How many articles the editorial board loads at once (the first in queue order). */
export const REVIEW_QUEUE_PAGE = 50;

export async function listReviewQueue(): Promise<{ items: ReviewQueueItem[]; total: number }> {
  // The order needs every waiting article, but only these few columns; the full articles (with their content) are
  // read for the first REVIEW_QUEUE_PAGE only.
  const light = await prisma.article.findMany({
    where: { status: "in_review", ...notCompanyArticle },
    select: { id: true, authorId: true, submittedAt: true, createdAt: true },
  });
  const priorityIds = await priorityAuthorIds([...new Set(light.map((r) => r.authorId))]);
  const waiting = (r: { submittedAt: Date | null; createdAt: Date }) => (r.submittedAt ?? r.createdAt).getTime();
  // Priority review (Professional and above) goes to the front; within each group the oldest submission is first.
  const firstIds = [...light]
    .sort((a, b) => (priorityIds.has(a.authorId) ? 0 : 1) - (priorityIds.has(b.authorId) ? 0 : 1) || waiting(a) - waiting(b) || a.id.localeCompare(b.id))
    .slice(0, REVIEW_QUEUE_PAGE)
    .map((r) => r.id);
  const position = new Map(firstIds.map((id, i) => [id, i]));

  const rows = await prisma.article.findMany({
    where: { id: { in: firstIds }, status: "in_review" },
    include: {
      category: { select: { name: true } },
      author: { select: { displayName: true, isVerified: true, rank: { select: { tier: true } } } },
      // Only the newest review counts (see ArticleReview).
      articleReviews: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { state: true, plagiarismPercent: true, aiPercent: true, plagiarismPassed: true, aiPassed: true, passed: true },
      },
    },
  });

  const views = await templateViewsFor(rows);
  const ordered = [...rows].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));

  const items = ordered.map((row) => ({
    id: row.id,
    title: row.title,
    author: row.author.displayName,
    authorRank: TIER_LABEL[row.author.rank?.tier ?? "bronze"] ?? "Contributor",
    authorVerified: row.author.isVerified,
    license: row.license,
    category: row.category.name,
    type: row.contentType,
    submittedAt: (row.submittedAt ?? row.createdAt).toISOString(),
    priority: priorityIds.has(row.authorId),
    originality: row.articleReviews[0] ?? null,
    content: row.content,
    destination: row.destination,
    format: row.format,
    summary: row.summary,
    template: row.template,
    templateVersion: row.template ? (row.templateVersion ?? 1) : null,
    templateView: row.template ? (views.get(viewKey(row.template, row.templateVersion)) ?? null) : null,
    language: row.language,
    legal: readLegal(row.aiScores),
  }));
  return { items, total: light.length };
}

export interface ArticleComment {
  id: string;
  author: string;
  verified: boolean;
  text: string;
  date: string;
  /** The viewer wrote it. */
  mine: boolean;
  /** The viewer may delete it (lib/comments.ts canDeleteComment). */
  canDelete: boolean;
}

export interface ArticleDetail {
  id: string;
  slug: string;
  title: string;
  category: string;
  content: string;
  author: string;
  authorId: string;
  authorRank: string;
  authorVerified: boolean;
  license: string;
  followerCount: number;
  isOwnArticle: boolean;
  followingAuthor: boolean;
  likes: number;
  liked: boolean;
  bookmarked: boolean;
  shares: number;
  comments: ArticleComment[];
  /** All comments on the article; `comments` holds the newest COMMENTS_SHOWN of them. */
  commentsTotal: number;
  /** Search title / description / keywords the author saved on submit, if any. */
  seo: SeoMetadata | null;
  /** magazine = shown as its magazine page; standalone = its own web article page (Independent Article Exchange). */
  format: "magazine" | "standalone";
  /** Standalone: the template it started from (lib/templates.ts), and the version, which it keeps for good. */
  template: string | null;
  /** Empty with a template set means version 1. */
  templateVersion: number | null;
  /** The look of that template version, for the reading page; null when Lens holds no such version. */
  templateView: TemplateView | null;
  /** The subtitle (the author's excerpt). */
  summary: string;
  contentType: string;
  language: string;
  /** ISO date it was published; null while unpublished. */
  publishedAt: string | null;
  readTimeMin: number;
  /** The brand a live sponsorship or placement is with, for the "Sponsored" disclosure; null when there is none. */
  sponsor: string | null;
  /** Lens Academic: the institution it was published through (and its department), the visibility rule, the DOI. */
  academic: { institutionName: string; institutionSlug: string; departmentName: string | null; academicOnly: boolean; doi: string | null } | null;
  /** The author's institution (affiliation badge), whether or not this article went through it. */
  authorAffiliation: { institutionName: string; institutionSlug: string } | null;
  /** The author's ORCID iD, and whether it came from ORCID sign-in. */
  authorOrcid: { id: string; verified: boolean } | null;
}

/** The search metadata saved in an article's aiScores blob, if any. */
function readSeo(aiScores: unknown): SeoMetadata | null {
  if (!aiScores || typeof aiScores !== "object" || !("seo" in aiScores)) return null;
  const seo = cleanSeo((aiScores as { seo: Record<string, unknown> }).seo ?? {});
  return seo.title || seo.description || seo.keywords.length > 0 ? seo : null;
}

/**
 * Who may open an article that isn't published: its author and commercial owner, MYHitch staff (review,
 * moderation, appeals), a reviewer of the institution it was submitted through, and members of the company it
 * was written for.
 */
async function mayOpenUnpublished(
  row: { authorId: string; ownerId: string | null; institutionId: string | null; orgId: string | null },
  userId: string | undefined,
): Promise<boolean> {
  if (!userId) return false;
  if (userId === row.authorId || userId === row.ownerId) return true;
  const [viewer, institutionMember, orgMember] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    row.institutionId
      ? prisma.institutionMember.findFirst({
          where: { institutionId: row.institutionId, userId, removedAt: null, pendingApproval: false, role: { in: ["owner", "admin", "editor"] } },
          select: { id: true },
        })
      : null,
    row.orgId ? prisma.orgMembership.findFirst({ where: { orgId: row.orgId, userId }, select: { id: true } }) : null,
  ]);
  return viewer?.role === "editor" || viewer?.role === "admin" || !!institutionMember || !!orgMember;
}

/** Full article for the reader page, with the current user's like/bookmark state. */
export async function getArticle(
  idOrSlug: string,
  userId?: string,
): Promise<ArticleDetail | null> {
  const row = await prisma.article.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    include: {
      category: { select: { name: true } },
      author: {
        select: { id: true, displayName: true, isVerified: true, rank: { select: { tier: true } }, profile: { select: { orcidId: true, orcidVerifiedAt: true } } },
      },
      institution: { select: { name: true, slug: true } },
      department: { select: { name: true } },
      comments: {
        orderBy: { createdAt: "desc" },
        take: COMMENTS_SHOWN,
        include: { user: { select: { displayName: true, role: true, isVerified: true } } },
      },
      _count: { select: { comments: true } },
      likes: userId ? { where: { userId }, select: { userId: true } } : false,
      bookmarks: userId ? { where: { userId }, select: { userId: true } } : false,
      nexboardReview: { select: { status: true } },
      // sponsorship disclosure: a deal struck through the Exchange Hub, or a live brand placement
      exchangeOpportunities: {
        where: { status: "published", agreedBrandName: { not: null } },
        orderBy: { resolvedAt: "desc" },
        take: 1,
        select: { agreedBrandName: true },
      },
      placements: {
        where: { status: "live", OR: [{ liveUntil: null }, { liveUntil: { gt: new Date() } }] },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { creativeAsset: true },
      },
    },
  });
  if (!row) return null;
  // rejected by MYHitch (NexBoard plan 13zj): only its writer can still open it, to fix it
  if (row.nexboardReview?.status === "rejected" && row.author.id !== userId) return null;
  // Drafts, articles in review, rejected and taken-down articles are not for readers: only the people who work on
  // them can open one by its id or slug.
  if (row.status !== "published" && !(await mayOpenUnpublished(row, userId))) return null;

  const [followingAuthor, followerCount, templateView, affiliation, viewerRole] = await Promise.all([
    userId && userId !== row.author.id
      ? prisma.follow.count({ where: { followerId: userId, followingId: row.author.id } }).then((n) => n > 0)
      : Promise.resolve(false),
    prisma.follow.count({ where: { followingId: row.author.id } }),
    templateViewFor(row.template, row.templateVersion),
    affiliationOf(row.author.id),
    userId ? prisma.user.findUnique({ where: { id: userId }, select: { role: true } }).then((u) => u?.role ?? null) : Promise.resolve(null),
  ]);
  const viewer = userId && viewerRole ? { id: userId, role: viewerRole } : null;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category.name,
    content: row.content,
    author: row.author.displayName,
    authorId: row.author.id,
    authorRank: TIER_LABEL[row.author.rank?.tier ?? "bronze"] ?? "Contributor",
    authorVerified: row.author.isVerified,
    license: row.license,
    followerCount,
    isOwnArticle: userId === row.author.id,
    followingAuthor,
    likes: row.likesCount,
    liked: Array.isArray(row.likes) && row.likes.length > 0,
    bookmarked: Array.isArray(row.bookmarks) && row.bookmarks.length > 0,
    shares: row.sharesCount,
    comments: row.comments.map((comment) => ({
      id: comment.id,
      author: `${comment.user.displayName} (${comment.user.role.toUpperCase()})`,
      verified: comment.user.isVerified,
      text: comment.text,
      date: comment.createdAt.toISOString().slice(0, 10),
      mine: userId === comment.userId,
      canDelete: canDeleteComment(viewer, comment, { authorId: row.author.id, ownerId: row.ownerId }),
    })),
    commentsTotal: row._count.comments,
    seo: readSeo(row.aiScores),
    format: row.format,
    template: row.template,
    templateVersion: row.template ? (row.templateVersion ?? 1) : null,
    templateView,
    summary: row.summary,
    contentType: row.contentType,
    language: row.language,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    readTimeMin: readingMinutes(wordsIn(row.content)),
    sponsor: sponsorOf(row.exchangeOpportunities[0]?.agreedBrandName, row.placements[0]?.creativeAsset),
    academic: row.institution
      ? {
          institutionName: row.institution.name,
          institutionSlug: row.institution.slug,
          departmentName: row.department?.name ?? null,
          academicOnly: row.academicOnly,
          doi: row.doi,
        }
      : null,
    authorAffiliation: affiliation ? { institutionName: affiliation.institutionName, institutionSlug: affiliation.institutionSlug } : null,
    authorOrcid: row.author.profile?.orcidId ? { id: row.author.profile.orcidId, verified: !!row.author.profile.orcidVerifiedAt } : null,
  };
}

function wordsIn(content: string): number {
  const text = readingOf(content)
    .blocks.map((b) => (b.type === "list" ? b.items.join(" ") : "text" in b ? b.text : ""))
    .join(" ");
  return text.split(/\s+/).filter(Boolean).length;
}

function sponsorOf(agreedBrand: string | null | undefined, creative: unknown): string | null {
  if (agreedBrand?.trim()) return agreedBrand.trim();
  if (creative && typeof creative === "object" && "brandName" in creative) {
    const brand = (creative as { brandName?: unknown }).brandName;
    if (typeof brand === "string" && brand.trim()) return brand.trim();
  }
  return null;
}
