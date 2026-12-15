"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";

export type ActionResult = { error: string } | { ok: true };

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) {
    throw new Error("Not authorized");
  }
  return session.user;
}

function articleIdFromSubject(subject: string): string {
  return subject.split(" — ")[0]?.trim() ?? "";
}

/** Uphold a copyright report: unpublish the article, strike the author, close the ticket. */
export async function removeArticle(ticketId: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const ticket = await prisma.disputeTicket.findUnique({ where: { id: ticketId } });
  if (!ticket) return { error: "Report not found." };

  const articleId = articleIdFromSubject(ticket.subject);
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { authorId: true, title: true },
  });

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
  await recordStaffAction(await staffActor(editor), "report.takedown", { type: "ticket", id: ticketId }, `${article?.title ?? articleId} (article ${articleId})`);

  revalidatePath("/trust-safety");
  revalidatePath("/explore");
  revalidatePath("/author-dashboard");
  return { ok: true };
}

/** Dismiss a copyright report as unfounded. */
export async function dismissReport(ticketId: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const r = await prisma.disputeTicket.updateMany({ where: { id: ticketId, status: "open" }, data: { status: "rejected" } });
  if (r.count === 0) return { error: "This report has already been handled." };
  const ticket = await prisma.disputeTicket.findUnique({ where: { id: ticketId }, select: { subject: true } });
  await recordStaffAction(await staffActor(editor), "report.dismiss", { type: "ticket", id: ticketId }, ticket?.subject);
  revalidatePath("/trust-safety");
  return { ok: true };
}

/** Editor decides a pending appeal: reinstate the article, or uphold the takedown. */
export async function resolveAppeal(ticketId: string, decision: "uphold" | "reinstate"): Promise<ActionResult> {
  const editor = await requireEditor();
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
        data: {
          userId: article.authorId,
          type: "appeal",
          text: `Your appeal for "${article.title}" was upheld — the article is live again.`,
        },
      }),
    ]);
  } else {
    await prisma.$transaction([
      prisma.notification.create({
        data: {
          userId: article.authorId,
          type: "appeal",
          text: `Your appeal for "${article.title}" was reviewed and denied. The removal stands.`,
        },
      }),
    ]);
  }
  await recordStaffAction(await staffActor(editor), decision === "reinstate" ? "appeal.reinstate" : "appeal.deny", { type: "ticket", id: ticketId }, `${article.title} (article ${articleId})`);

  revalidatePath("/trust-safety");
  revalidatePath("/author-dashboard");
  revalidatePath("/explore");
  return { ok: true };
}

/** Suspend an author after repeated copyright violations — blocks new submissions. */
export async function suspendAuthor(userId: string, reason: string): Promise<ActionResult> {
  const actor = await requireEditor();
  const text = reason.trim().slice(0, 500);
  if (!text) return { error: "A reason is required." };
  if (userId === actor.id) return { error: "You can't suspend your own account." };
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, displayName: true } });
  if (!target) return { error: "Account not found." };
  // Suspending MYHitch staff is an admin decision, never one editor's.
  if ((target.role === "editor" || target.role === "admin") && actor.role !== "admin") {
    return { error: "Only an admin can suspend an editor or admin account." };
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { suspended: true } }),
    prisma.notification.create({
      data: { userId, type: "suspended", text: `Your account was suspended: ${text}` },
    }),
  ]);
  await recordStaffAction(await staffActor(actor), "user.suspend", { type: "user", id: userId }, `${target.displayName} · ${text}`);

  revalidatePath("/trust-safety");
  return { ok: true };
}

/** Lift a suspension. */
export async function unsuspendAuthor(userId: string): Promise<ActionResult> {
  const actor = await requireEditor();
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, displayName: true } });
  if (!target) return { error: "Account not found." };
  if ((target.role === "editor" || target.role === "admin") && actor.role !== "admin") {
    return { error: "Only an admin can lift a suspension on an editor or admin account." };
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { suspended: false } }),
    prisma.notification.create({
      data: { userId, type: "suspended", text: "Your account suspension has been lifted." },
    }),
  ]);
  await recordStaffAction(await staffActor(actor), "user.unsuspend", { type: "user", id: userId }, target.displayName);
  revalidatePath("/trust-safety");
  return { ok: true };
}
