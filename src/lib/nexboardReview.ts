import "server-only";

import { createHash, timingSafeEqual } from "crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { startReview } from "@/lib/articleReview";
import { isReviewStale } from "@/lib/reviewScoring";
import { coverOf } from "@/lib/hubCompany";
import { articleJsonToText } from "@/lib/writingCheck";
import { LEGAL_CHECKS, type LegalReview } from "@/lib/legalReviewTypes";
import { KeyThrottle, clientAddress } from "@/lib/keyThrottle";

/**
 * MYHitch NexBoard's approval gate for Lens (NexBoard plan 13zj).
 *
 * NexBoard checks every published, public article: the writer's standing, rights, completeness, length, Lens's own originality
 * scan and legal check, and banned content. It posts each decision here:
 *  - rejected: the article goes back to changes_requested with the reasons as a revision note, and the writer is notified. It
 *    leaves every reader list (they all show only "published"), and NOT_REJECTED keeps it hidden even if it is published again
 *    unchanged. The writer fixes it, resubmits, publishes, and NexBoard checks it again.
 *  - approved: kept; the writer is told only when it undoes a rejection.
 */

function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

const keyThrottle = new KeyThrottle("nexboard-api");

/**
 * A response refusing the call, or null when NexBoard's key (NEXBOARD_API_KEY) is right. A caller that gets the key wrong
 * too often is refused with 429 for a while (lib/keyThrottle).
 */
export function nexboardDenied(request: Request): NextResponse | null {
  const expected = process.env.NEXBOARD_API_KEY;
  if (!expected) return NextResponse.json({ error: "NexBoard integration is not configured yet. Add NEXBOARD_API_KEY." }, { status: 501 });
  const client = clientAddress(request);
  const wait = keyThrottle.retryAfter(client);
  if (wait > 0) return NextResponse.json({ error: "Too many wrong API keys. Try again later." }, { status: 429, headers: { "Retry-After": String(wait) } });
  const given = request.headers.get("x-api-key") ?? "";
  if (!given || !sameSecret(given, expected)) {
    keyThrottle.fail(client);
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  keyThrottle.succeed(client);
  return null;
}

const MAX_TEXT = 30_000;
const BLOCKING = LEGAL_CHECKS.filter((c) => c.id !== "standards").map((c) => c.id as string);

/** What the legal check found, when it ran: the blocking checks not marked clear. */
function legalOf(aiScores: unknown): { ran: boolean; flagged: { label: string; status: string; summary: string }[] } {
  const review = aiScores && typeof aiScores === "object" ? (aiScores as { legalReview?: LegalReview }).legalReview : undefined;
  if (!review || !review.available || !Array.isArray(review.checks)) return { ran: false, flagged: [] };
  return {
    ran: true,
    flagged: review.checks
      .filter((c) => BLOCKING.includes(c.id) && c.status !== "clear")
      .map((c) => ({ label: c.label, status: c.status, summary: c.summary })),
  };
}

/** What NexBoard's article checks read about one article (shared by the review queue and the Exchange Hub list). */
export const REVIEW_ITEM_SELECT = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  content: true,
  contentType: true,
  lane: true,
  license: true,
  rightsAttested: true,
  aiScores: true,
  publishedAt: true,
  status: true,
  format: true,
  template: true,
  templateVersion: true,
  language: true,
  publishTier: true,
  publishFeeCents: true,
  publicationOrders: { where: { status: "paid" }, take: 1, select: { paidAt: true } },
  category: { select: { name: true } },
  _count: { select: { tags: true } },
  author: { select: { id: true, displayName: true, suspended: true, role: true } },
  articleReviews: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, state: true, passed: true, plagiarismPercent: true, aiPercent: true, maxPlagiarism: true, maxAi: true, error: true, createdAt: true },
  },
  nexboardReview: { select: { status: true, reviewedAt: true } },
} satisfies Prisma.ArticleSelect;

export type ReviewItemRow = Prisma.ArticleGetPayload<{ select: typeof REVIEW_ITEM_SELECT }>;

/** One article as NexBoard's checks read it. */
export function reviewItemOf(a: ReviewItemRow) {
  const text = (articleJsonToText(a.content) || a.content).trim();
  const review = a.articleReviews[0] ?? null;
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    summary: a.summary,
    contentType: a.contentType,
    lane: a.lane,
    category: a.category?.name ?? null,
    tags: a._count.tags,
    words: text ? text.split(/\s+/).length : 0,
    text: text.slice(0, MAX_TEXT),
    hasImage: coverOf(a.content) !== null,
    license: a.license,
    rightsAttested: a.rightsAttested,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    // contract 13zz11, Part 3: the article's format, its template and version (null with a template means 1), its language
    format: a.format,
    template: a.template,
    templateVersion: a.templateVersion,
    language: a.language,
    // pay per publication: what its author paid to publish it; null for articles from before packages
    package: a.publishTier ? { tier: a.publishTier, feeCents: a.publishFeeCents ?? 0, paid: a.publicationOrders.length > 0, paidAt: a.publicationOrders[0]?.paidAt?.toISOString() ?? null } : null,
    writer: { id: a.author.id, name: a.author.displayName, suspended: a.author.suspended, role: a.author.role },
    originality: review
      ? {
          id: review.id,
          state: review.state,
          passed: review.passed,
          stale: review.state === "pending" && isReviewStale(review.createdAt),
          plagiarismPercent: review.plagiarismPercent,
          aiPercent: review.aiPercent,
          maxPlagiarism: review.maxPlagiarism,
          maxAi: review.maxAi,
          error: review.error,
          createdAt: review.createdAt.toISOString(),
        }
      : null,
    legal: legalOf(a.aiScores),
    nexboardReview: a.nexboardReview ? { status: a.nexboardReview.status, reviewedAt: a.nexboardReview.reviewedAt.toISOString() } : null,
  };
}

export const REVIEW_QUEUE_MAX = 1000;

/** A page cursor: the last row's publish time and id. */
export function parseQueueCursor(raw: string | null): { at: Date; id: string } | null | "bad" {
  if (!raw) return null;
  const [iso, id] = raw.split("|");
  const at = new Date(iso ?? "");
  return Number.isNaN(at.getTime()) || !id || id.length > 100 ? "bad" : { at, id };
}

/**
 * Published, public articles with what NexBoard's checks need, newest first. Rejected ones included, so NexBoard sees
 * them change. Paged: up to `limit` (default and most REVIEW_QUEUE_MAX) after `cursor`; `capped` says more are left and
 * `nextCursor` fetches them (it used to stop at 1000 without saying so).
 */
export async function reviewQueue(opts: { limit?: number; cursor?: { at: Date; id: string } | null } = {}) {
  const limit = Math.max(1, Math.min(REVIEW_QUEUE_MAX, opts.limit ?? REVIEW_QUEUE_MAX));
  const c = opts.cursor;
  const rows = await prisma.article.findMany({
    where: {
      status: "published",
      lane: { in: ["public", "hybrid"] },
      ...(c ? { OR: [{ publishedAt: { lt: c.at } }, { publishedAt: c.at, id: { lt: c.id } }] } : {}),
    },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: REVIEW_ITEM_SELECT,
  });
  const capped = rows.length > limit;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(reviewItemOf),
    capped,
    nextCursor: capped && last?.publishedAt ? `${last.publishedAt.toISOString()}|${last.id}` : null,
  };
}

function refreshViews() {
  for (const p of ["/explore", "/magazine", "/categories", "/author-dashboard", "/submit-article", "/editorial"]) revalidatePath(p);
}

/**
 * Applies NexBoard's decision. A rejection sends a published article back for changes with the reasons, and notifies the
 * writer once per change of decision. Returns the writer's MYHitch login id, so NexBoard can ask the hub to tell them in the app.
 */
export async function applyDecision(articleId: string, status: "approved" | "rejected", reasons: string[]) {
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      id: true,
      title: true,
      status: true,
      authorId: true,
      author: { select: { platformIdentity: { select: { myhitchId: true } } } },
    },
  });
  if (!article) return null;

  const why = reasons.length ? ` ${reasons.join(" ")}` : "";
  const now = new Date();

  // Both the "tell the writer" and the "send it back" steps are claimed with conditional updates inside one
  // transaction, so two copies of the same decision arriving at once notify the writer (and add the revision) once.
  const { tell, sendBack } = await prisma.$transaction(async (tx) => {
    await tx.nexboardReview.upsert({
      where: { articleId },
      create: { articleId, status, reasons, reviewedAt: now },
      update: { status, reasons, reviewedAt: now },
    });
    // The writer hears about a rejection, and about an approval that undoes one: once per change of decision.
    const claimedTell = await tx.nexboardReview.updateMany({
      where: { articleId, ...(status === "rejected" ? { OR: [{ notifiedStatus: null }, { notifiedStatus: { not: "rejected" } }] } : { notifiedStatus: "rejected" }) },
      data: { notifiedStatus: status, notifiedAt: now },
    });
    // Only a published article is sent back: one the writer already took down or is editing stays where it is.
    const sentBack = status === "rejected" ? (await tx.article.updateMany({ where: { id: articleId, status: "published" }, data: { status: "changes_requested" } })).count > 0 : false;
    if (sentBack) {
      await tx.revision.create({
        data: { articleId, note: `[MYHitch review] Not approved, so it was taken down from Lens and the MYHitch app.${why} Fix this, then resubmit and publish it again.` },
      });
    }
    const told = claimedTell.count > 0;
    if (told) {
      await tx.notification.create({
        data: {
          userId: article.authorId,
          type: status === "rejected" ? "rejected" : "publish",
          text:
            status === "rejected"
              ? `“${article.title}” wasn't approved by MYHitch, so readers and the MYHitch app can't see it.${why} Edit it in Submit Article, resubmit and publish it again.`
              : article.status === "published"
                ? `“${article.title}” is approved by MYHitch and visible again on Lens and in the MYHitch app.`
                : `“${article.title}” is approved by MYHitch. Publish it again from Submit Article to make it visible.`,
        },
      });
    }
    return { tell: told, sendBack: sentBack };
  });
  refreshViews();
  return { notified: tell, sentBack: sendBack, writer: { myhitchId: article.author.platformIdentity?.myhitchId ?? null } };
}

/** Starts Lens's originality scan for an article that has none (older and company articles), unless one is already running. */
/**
 * Each scan is a paid Copyleaks call, so one runs only when the article has no result yet: a finished check is
 * answered with "done" (its result is in the article's review), a running one with "running". Only a check that
 * failed, or stalled, starts again.
 */
export async function startOriginalityCheck(articleId: string): Promise<"started" | "running" | "done" | "missing"> {
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } });
  if (!article) return "missing";
  const latest = await prisma.articleReview.findFirst({ where: { articleId }, orderBy: { createdAt: "desc" }, select: { state: true, createdAt: true } });
  if (latest?.state === "completed") return "done";
  if (latest?.state === "pending" && !isReviewStale(latest.createdAt)) return "running";
  await startReview(articleId);
  return "started";
}
