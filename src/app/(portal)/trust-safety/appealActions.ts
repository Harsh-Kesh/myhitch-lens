"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";

import { auth } from "@/auth";
import { hasStandingTakedown } from "@/lib/appeals";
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

/**
 * Editor decides a non-copyright editorial appeal (plagiarism flag, category,
 * rejection dispute, other). "resolve" sides with the author and applies
 * whatever remedy fits the appeal's reason; "deny" leaves the original
 * decision standing.
 */
export async function resolveEditorialAppeal(input: {
  ticketId: string;
  decision: "resolve" | "deny";
  note: string;
  newCategoryId?: string;
}): Promise<ActionResult> {
  const editor = await requireEditor();
  const note = String(input.note ?? "").trim().slice(0, 4000);
  if (!note) return { error: "A response note is required." };

  const ticket = await prisma.disputeTicket.findUnique({ where: { id: input.ticketId } });
  if (!ticket) return { error: "Appeal not found." };
  if (!["open", "under_review"].includes(ticket.status)) {
    return { error: "This appeal has already been decided." };
  }

  const articleId = articleIdFromSubject(ticket.subject);
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { authorId: true, title: true, status: true },
  });
  if (!article) return { error: "Article not found." };

  // Claim the appeal so two editors (or a double click) can't both decide it.
  const claimed = await prisma.disputeTicket.updateMany({
    where: { id: ticket.id, status: { in: ["open", "under_review"] } },
    data: { status: input.decision === "deny" ? "rejected" : "resolved" },
  });
  if (claimed.count === 0) return { error: "This appeal has already been decided." };

  if (input.decision === "deny") {
    await prisma.$transaction([
      prisma.notification.create({
        data: {
          userId: article.authorId,
          type: "appeal",
          text: `Your appeal for "${article.title}" was reviewed and denied: ${note}`,
        },
      }),
    ]);
    await recordStaffAction(await staffActor(editor), "editorial_appeal.deny", { type: "ticket", id: ticket.id }, `${article.title} · ${note}`);
    revalidatePath("/trust-safety");
    return { ok: true };
  }

  // decision === "resolve" — apply whatever remedy actually fits the reason.
  const ops: Prisma.PrismaPromise<unknown>[] = [];

  let resolutionNote = note;
  // A copyright takedown is never undone here: only its own appeal (moderation resolveAppeal) can reinstate it.
  if (ticket.reason === "editorial" && article.status === "rejected" && !(await hasStandingTakedown(articleId))) {
    ops.push(prisma.article.update({ where: { id: articleId }, data: { status: "in_review" } }));
    resolutionNote += " Your article has been sent back for a fresh editorial review.";
  } else if (ticket.reason === "category" && input.newCategoryId) {
    ops.push(prisma.article.update({ where: { id: articleId }, data: { categoryId: input.newCategoryId } }));
    resolutionNote += " The article's category has been updated.";
  }

  ops.push(
    prisma.notification.create({
      data: {
        userId: article.authorId,
        type: "appeal",
        text: `Your appeal for "${article.title}" was resolved: ${resolutionNote}`,
      },
    }),
  );

  await prisma.$transaction(ops);
  await recordStaffAction(await staffActor(editor), "editorial_appeal.resolve", { type: "ticket", id: ticket.id }, `${article.title} · ${resolutionNote}`);
  revalidatePath("/trust-safety");
  revalidatePath("/author-dashboard");
  return { ok: true };
}
