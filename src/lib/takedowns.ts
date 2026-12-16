import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * Copyright takedowns and their appeals: what an editor's decision (moderation/actions.ts) and a decision from MYHitch
 * Legal through NexBoard (legalMatters.ts) both do. Each claims its ticket first, so it happens once.
 */

type Done<T = object> = ({ ok: true } & T) | { error: string };

export const articleIdFromSubject = (subject: string) => subject.split(" — ")[0]?.trim() ?? "";

/** Uphold a copyright report: unpublish the article, strike the author, close the ticket and the article's other open reports. */
export async function takedownArticle(ticketId: string): Promise<Done<{ articleId: string; title: string | null }>> {
  const ticket = await prisma.disputeTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Report not found." };
  const articleId = articleIdFromSubject(ticket.subject);
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { authorId: true, title: true } });

  // Claim the report first: a double click, or two editors at once, must not strike the author twice.
  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.disputeTicket.updateMany({ where: { id: ticketId, status: "open" }, data: { status: "resolved" } });
    if (claimed.count === 0) return false;
    if (!article) return true;
    await tx.article.update({ where: { id: articleId }, data: { status: "rejected" } });
    await tx.user.update({ where: { id: article.authorId }, data: { copyrightStrikes: { increment: 1 } } });
    // Other open reports on the same article are answered by this takedown: close them so they can't strike again.
    await tx.disputeTicket.updateMany({
      where: { id: { not: ticketId }, status: "open", subject: { startsWith: `${articleId} — ` } },
      data: { status: "resolved" },
    });
    await tx.notification.create({
      data: {
        userId: article.authorId,
        type: "takedown",
        text: `Your article "${article.title}" was removed following a copyright report. You can appeal this decision from your dashboard.`,
      },
    });
    return true;
  });
  if (!done) return { error: "This report has already been handled." };
  return { ok: true, articleId, title: article?.title ?? null };
}

/** Dismiss a copyright report as unfounded. */
export async function dismissCopyrightReport(ticketId: string): Promise<Done<{ subject: string | null }>> {
  const r = await prisma.disputeTicket.updateMany({ where: { id: ticketId, status: "open" }, data: { status: "rejected" } });
  if (r.count === 0) return { error: "This report has already been handled." };
  const ticket = await prisma.disputeTicket.findUnique({ where: { id: ticketId }, select: { subject: true } });
  return { ok: true, subject: ticket?.subject ?? null };
}

/** Decide a pending appeal against a takedown: reinstate the article, or uphold the takedown. */
export async function decideTakedownAppeal(ticketId: string, decision: "uphold" | "reinstate"): Promise<Done<{ articleId: string; title: string }>> {
  const ticket = await prisma.disputeTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Report not found." };
  if (ticket.appealStatus !== "pending") return { error: "This appeal has already been decided." };

  const articleId = articleIdFromSubject(ticket.subject);
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { authorId: true, title: true } });
  if (!article) return { error: "Article not found." };

  // Claim the appeal so two editors (or a double click) can't both decide it.
  const claimed = await prisma.disputeTicket.updateMany({
    where: { id: ticketId, appealStatus: "pending" },
    data: { appealStatus: decision === "reinstate" ? "upheld" : "denied" },
  });
  if (claimed.count === 0) return { error: "This appeal has already been decided." };

  if (decision === "reinstate") {
    await prisma.$transaction([
      prisma.article.update({ where: { id: articleId }, data: { status: "published" } }),
      // The takedown is reversed — the earlier strike shouldn't stand against the author.
      prisma.user.update({ where: { id: article.authorId }, data: { copyrightStrikes: { decrement: 1 } } }),
      prisma.notification.create({
        data: { userId: article.authorId, type: "appeal", text: `Your appeal for "${article.title}" was upheld — the article is live again.` },
      }),
    ]);
  } else {
    await prisma.notification.create({
      data: { userId: article.authorId, type: "appeal", text: `Your appeal for "${article.title}" was reviewed and denied. The removal stands.` },
    });
  }
  return { ok: true, articleId, title: article.title };
}
