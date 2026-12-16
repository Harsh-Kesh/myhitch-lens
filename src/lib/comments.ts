import "server-only";

import { prisma } from "@/lib/prisma";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";

/**
 * Article comments beyond posting: limits, deleting, reporting, and the staff queue of reported comments
 * (Trust & Safety > Reported comments). Reports are ModerationFlag rows with targetType "comment".
 */

export const MAX_COMMENT_CHARS = 2000;
/** At most this many comments per person in COMMENT_WINDOW_MS, across all articles. */
export const MAX_COMMENTS_PER_WINDOW = 5;
export const COMMENT_WINDOW_MS = 60_000;
/** The article page shows the newest this many comments. */
export const COMMENTS_SHOWN = 100;
const MAX_REASON = 500;
/** Open reports a person may have at once, so the queue can't be flooded. */
const MAX_OPEN_REPORTS = 20;

type Result = { ok: true } | { error: string };

const isStaff = (role: string | null | undefined) => role === "editor" || role === "admin";

/** Whether the person may post another comment now (the rate limit). */
export async function commentRateLimited(userId: string): Promise<boolean> {
  const recent = await prisma.comment.count({ where: { userId, createdAt: { gt: new Date(Date.now() - COMMENT_WINDOW_MS) } } });
  return recent >= MAX_COMMENTS_PER_WINDOW;
}

/**
 * Who may delete a comment: the person who wrote it, the article's author or owner (it's their page), and MYHitch
 * editors and admins. Pure, for the article page and the action.
 */
export function canDeleteComment(viewer: { id: string; role: string } | null, comment: { userId: string }, article: { authorId: string; ownerId: string | null }): boolean {
  if (!viewer) return false;
  return viewer.id === comment.userId || viewer.id === article.authorId || viewer.id === article.ownerId || isStaff(viewer.role);
}

/** Deletes one comment if the caller may (canDeleteComment). Staff deleting someone else's comment is audited. */
export async function deleteCommentAs(viewer: { id: string; role: string }, commentId: string): Promise<Result & { articleId?: string }> {
  if (typeof commentId !== "string" || !commentId) return { error: "Comment not found." };
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: { id: true, userId: true, text: true, articleId: true, article: { select: { authorId: true, ownerId: true, title: true } } },
  });
  if (!comment) return { error: "This comment was already deleted." };
  if (!canDeleteComment(viewer, comment, comment.article)) return { error: "You can't delete this comment." };
  await prisma.$transaction([
    prisma.comment.deleteMany({ where: { id: comment.id } }),
    // Its open reports are answered: nothing is left to look at.
    prisma.moderationFlag.updateMany({ where: { targetType: "comment", targetId: comment.id, resolved: false }, data: { resolved: true } }),
  ]);
  const ownOrAuthor = viewer.id === comment.userId || viewer.id === comment.article.authorId || viewer.id === comment.article.ownerId;
  if (!ownOrAuthor && isStaff(viewer.role)) {
    await recordStaffAction(await staffActor(viewer), "comment.remove", { type: "comment", id: comment.id }, `on "${comment.article.title}" · ${comment.text}`);
  }
  return { ok: true, articleId: comment.articleId };
}

/** A signed-in reader reports someone else's comment to MYHitch staff. One open report per person and comment. */
export async function reportCommentAs(userId: string, commentId: string, reason: string): Promise<Result> {
  if (typeof commentId !== "string" || !commentId) return { error: "Comment not found." };
  const text = String(reason ?? "").trim().slice(0, MAX_REASON);
  if (!text) return { error: "Say briefly what is wrong with this comment." };
  const comment = await prisma.comment.findUnique({ where: { id: commentId }, select: { id: true, userId: true, article: { select: { status: true } } } });
  if (!comment || comment.article.status !== "published") return { error: "Comment not found." };
  if (comment.userId === userId) return { error: "You can delete your own comment instead." };
  const [already, open] = await Promise.all([
    prisma.moderationFlag.findFirst({ where: { targetType: "comment", targetId: commentId, reporterId: userId, resolved: false }, select: { id: true } }),
    prisma.moderationFlag.count({ where: { reporterId: userId, resolved: false } }),
  ]);
  if (already) return { error: "You've already reported this comment. Staff will look at it." };
  if (open >= MAX_OPEN_REPORTS) return { error: "You have many reports waiting. Staff will get to them soon." };
  await prisma.moderationFlag.create({ data: { targetType: "comment", targetId: commentId, reporterId: userId, reason: text } });
  return { ok: true };
}

export interface CommentReportRow {
  commentId: string;
  text: string;
  authorName: string;
  articleId: string;
  articleTitle: string;
  postedAt: string;
  reports: number;
  reasons: string[];
  firstReportedAt: string;
}

/** Reported comments still waiting, the longest waiting first, grouped by comment. */
export async function listCommentReports(limit = 100): Promise<CommentReportRow[]> {
  const flags = await prisma.moderationFlag.findMany({
    where: { targetType: "comment", resolved: false },
    orderBy: { createdAt: "asc" },
    take: limit * 5,
    select: { targetId: true, reason: true, createdAt: true },
  });
  const byComment = new Map<string, { reasons: string[]; first: Date }>();
  for (const f of flags) {
    const g = byComment.get(f.targetId);
    if (g) g.reasons.push(f.reason);
    else byComment.set(f.targetId, { reasons: [f.reason], first: f.createdAt });
  }
  const ids = [...byComment.keys()].slice(0, limit);
  if (ids.length === 0) return [];
  const comments = await prisma.comment.findMany({
    where: { id: { in: ids } },
    select: { id: true, text: true, createdAt: true, user: { select: { displayName: true } }, article: { select: { id: true, title: true } } },
  });
  const found = new Map(comments.map((c) => [c.id, c]));
  return ids.flatMap((id) => {
    const c = found.get(id);
    const g = byComment.get(id)!;
    if (!c) return [];
    return [{
      commentId: c.id,
      text: c.text,
      authorName: c.user.displayName,
      articleId: c.article.id,
      articleTitle: c.article.title,
      postedAt: c.createdAt.toISOString(),
      reports: g.reasons.length,
      reasons: [...new Set(g.reasons)].slice(0, 5),
      firstReportedAt: g.first.toISOString(),
    }];
  });
}

/** Staff decide that a reported comment can stay: its open reports are closed. */
export async function dismissCommentReportsAs(staff: { id: string; role: string }, commentId: string): Promise<Result> {
  if (!isStaff(staff.role)) return { error: "Not authorized" };
  const r = await prisma.moderationFlag.updateMany({ where: { targetType: "comment", targetId: commentId, resolved: false }, data: { resolved: true } });
  if (r.count === 0) return { error: "These reports were already handled." };
  await recordStaffAction(await staffActor(staff), "comment_report.dismiss", { type: "comment", id: commentId }, `${r.count} report(s) dismissed`);
  return { ok: true };
}
