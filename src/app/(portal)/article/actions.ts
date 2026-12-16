"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { appealTakedownFor, fileEditorialAppealFor, type EditorialAppealReason as Reason } from "@/lib/appeals";
import { countArticleShare, countArticleView } from "@/lib/articleStats";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import { commentRateLimited, deleteCommentAs, MAX_COMMENT_CHARS, reportCommentAs } from "@/lib/comments";
import { prisma } from "@/lib/prisma";
import { syncContributorRank } from "@/lib/ranking";

const MAX_REPORT_CHARS = 4000;

/**
 * A published article's author, or null. Reader actions (views, shares, likes, comments, bookmarks, reports)
 * only apply to published articles: a draft or a taken-down article isn't open to readers (see getArticle).
 */
async function publishedArticle(articleId: string): Promise<{ authorId: string; title: string } | null> {
  if (typeof articleId !== "string" || !articleId) return null;
  return prisma.article.findFirst({ where: { id: articleId, status: "published" }, select: { authorId: true, title: true } });
}

/**
 * Record a read: increment the article's view counter and log an analytics
 * event. The author's own views are ignored so metrics stay honest. Called
 * once per session per article from the client (deduped there). The counting
 * is shared with the MYHitch app (src/lib/articleStats.ts).
 */
export async function recordArticleView(articleId: string): Promise<void> {
  const session = await auth();
  if (!(await publishedArticle(articleId))) return;
  await countArticleView(articleId, session?.user?.id ?? null);
}

/**
 * Record a share (Web Share API completed, or the link was copied). Same
 * anti-gaming exclusion as recordArticleView — the author can't inflate their
 * own count — and it counts toward the author's contributor ranking.
 */
export async function recordArticleShare(articleId: string): Promise<void> {
  const session = await auth();
  if (!(await publishedArticle(articleId))) return;
  await countArticleShare(articleId, session?.user?.id ?? null);
}

/** File a copyright/infringement report against an article → moderation queue. */
export async function reportCopyright(
  articleId: string,
  details: string,
): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in to report." };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };
  const text = details.trim().slice(0, MAX_REPORT_CHARS);
  if (!text) return { error: "Describe the issue so a moderator can act on it." };

  const article = await publishedArticle(articleId);
  if (!article) return { error: "Article not found." };

  await prisma.$transaction([
    prisma.disputeTicket.create({
      data: {
        userId: session.user.id,
        subject: `${articleId} — ${article.title}`,
        reason: "copyright",
        justify: text,
      },
    }),
    prisma.notification.createMany({
      data: (
        await prisma.user.findMany({ where: { role: { in: ["editor", "admin"] } }, select: { id: true } })
      ).map((u) => ({
        userId: u.id,
        type: "copyright_report",
        text: `Copyright report filed against "${article.title}".`,
      })),
    }),
  ]);

  return { ok: true };
}

/** Author files a counter-notice against a copyright takedown of their article. */
export async function appealTakedown(
  articleId: string,
  appealText: string,
): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in." };
  const result = await appealTakedownFor({ id: session.user.id, name: session.user.name }, articleId, appealText);
  if ("error" in result) return { error: result.error };
  return { ok: true };
}

export type EditorialAppealReason = Reason;

/**
 * Author disputes a non-copyright editorial call on their own article — an
 * inaccurate plagiarism flag, a miscategorisation, a rejection they think was
 * unfair, or anything else. Separate from `appealTakedown`, which is only for
 * reversing a copyright takedown. The rules are in src/lib/appeals.ts.
 */
export async function fileEditorialAppeal(input: {
  articleId: string;
  reason: EditorialAppealReason;
  justify: string;
}): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in." };
  const result = await fileEditorialAppealFor({ id: session.user.id, name: session.user.name }, input);
  if ("error" in result) return { error: result.error };

  revalidatePath("/author-dashboard");
  return { ok: true };
}

/** Toggle the current user's like on an article and keep the counter in sync. */
export async function toggleLike(articleId: string): Promise<void> {
  const session = await auth();
  if (!session?.user) return;
  const userId = session.user.id;

  const [existing, article, suspended] = await Promise.all([
    prisma.like.findUnique({ where: { userId_articleId: { userId, articleId } } }),
    publishedArticle(articleId),
    isSuspended(userId),
  ]);
  if (!article || suspended) return;

  // deleteMany/createMany(skipDuplicates) so a double click can't fail on the unique key or miscount.
  if (existing) {
    await prisma.$transaction(async (tx) => {
      const r = await tx.like.deleteMany({ where: { userId, articleId } });
      if (r.count) await tx.article.update({ where: { id: articleId }, data: { likesCount: { decrement: r.count } } });
    });
  } else {
    await prisma.$transaction(async (tx) => {
      const r = await tx.like.createMany({ data: [{ userId, articleId }], skipDuplicates: true });
      if (r.count) await tx.article.update({ where: { id: articleId }, data: { likesCount: { increment: r.count } } });
    });
  }
  await syncContributorRank(article.authorId);

  revalidatePath("/article");
  revalidatePath("/explore");
}

/** Toggle the current user's bookmark on an article. */
export async function toggleBookmark(articleId: string): Promise<void> {
  const session = await auth();
  if (!session?.user) return;
  const userId = session.user.id;

  const existing = await prisma.bookmark.findUnique({
    where: { userId_articleId: { userId, articleId } },
  });
  if (existing) {
    await prisma.bookmark.deleteMany({ where: { userId, articleId } });
  } else {
    // Only a published article can be saved (removing a saved one always works).
    if (!(await publishedArticle(articleId))) return;
    await prisma.bookmark.createMany({ data: [{ userId, articleId }], skipDuplicates: true });
  }

  revalidatePath("/article");
  revalidatePath("/reader-dashboard");
}

/** Follow / unfollow an author from the article page. */
export async function toggleFollow(authorId: string): Promise<void> {
  const session = await auth();
  if (!session?.user) return;
  const followerId = session.user.id;
  if (followerId === authorId) return; // can't follow yourself

  const existing = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId, followingId: authorId } },
  });
  if (existing) {
    await prisma.follow.delete({
      where: { followerId_followingId: { followerId, followingId: authorId } },
    });
  } else {
    await prisma.follow.create({ data: { followerId, followingId: authorId } });
  }

  revalidatePath("/article");
  revalidatePath("/reader-dashboard");
}

/** Post a comment as the current user. */
export async function postComment(articleId: string, text: string): Promise<{ error: string } | void> {
  const session = await auth();
  if (!session?.user) return;
  const body = String(text ?? "").trim();
  if (!body) return;
  if (body.length > MAX_COMMENT_CHARS) return { error: `Keep comments under ${MAX_COMMENT_CHARS} characters.` };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };

  const article = await publishedArticle(articleId);
  if (!article) return { error: "Article not found." };
  if (article.authorId === session.user.id) {
    return { error: "You can't comment on your own article." };
  }
  if (await commentRateLimited(session.user.id)) return { error: "You're commenting very fast. Wait a minute and try again." };

  await prisma.comment.create({
    data: { articleId, userId: session.user.id, text: body },
  });
  await syncContributorRank(article.authorId);
  revalidatePath("/article");
}

/** Delete a comment: your own, one on your article, or (editors and admins) any. */
export async function deleteComment(commentId: string): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in." };
  const res = await deleteCommentAs({ id: session.user.id, role: session.user.role }, commentId);
  if ("error" in res) return { error: res.error };
  if (res.articleId) {
    const article = await prisma.article.findUnique({ where: { id: res.articleId }, select: { authorId: true } });
    if (article) await syncContributorRank(article.authorId);
  }
  revalidatePath("/article");
  revalidatePath("/trust-safety");
  return { ok: true };
}

/** Report someone else's comment to MYHitch staff. */
export async function reportComment(commentId: string, reason: string): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in to report." };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };
  const res = await reportCommentAs(session.user.id, commentId, reason);
  if ("error" in res) return res;
  revalidatePath("/trust-safety");
  return { ok: true };
}

/** Lens Academic: ask the author of an academic article about working together (lib/researchContact.ts). */
export async function contactResearcher(input: {
  articleId: string;
  purpose: string;
  organisation: string;
  message: string;
}): Promise<{ error: string } | { ok: true }> {
  const session = await auth();
  if (!session?.user?.id) return { error: "Please sign in to contact the researcher." };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };
  const { createResearchContact } = await import("@/lib/researchContact");
  return createResearchContact(session.user.id, {
    articleId: String(input.articleId).slice(0, 100),
    purpose: input.purpose,
    organisation: String(input.organisation ?? "").slice(0, 300),
    message: String(input.message ?? "").slice(0, 4000),
  });
}
