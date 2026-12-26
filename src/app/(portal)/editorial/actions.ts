"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { formatAud } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { articleAwaitsPayment } from "@/lib/publicationOrders";
import { announcePublished, isFutureSchedule } from "@/lib/scheduledPublishing";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";

export type ActionResult = { error: string } | { ok: true };

/** Only articles waiting in the editorial queue can be decided here (see listReviewQueue). */
const REVIEWABLE = "in_review" as const;
const NOT_WAITING = "This article isn't waiting for review any more: someone may already have decided it. Refresh the queue.";
const MAX_NOTE = 4000;

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) {
    throw new Error("Not authorized");
  }
  return session.user;
}

/** Approve a submission and make it live (optionally at a chosen date). */
export async function approveAndPublish(articleId: string, scheduleISO?: string): Promise<ActionResult> {
  const editor = await requireEditor();

  const existing = await prisma.article.findUnique({ where: { id: articleId }, select: { destination: true, title: true, authorId: true, publishFeeCents: true } });
  if (!existing) return { error: "Article not found." };
  if (existing.destination === "exchange_hub") {
    return { error: "This article is destined for the Exchange Hub: resolve it from there instead of publishing directly." };
  }

  const when = scheduleISO ? new Date(scheduleISO) : new Date();
  if (Number.isNaN(when.getTime())) return { error: "That publication date isn't valid." };
  // A future date schedules it: not public and nobody notified until then (lib/scheduledPublishing.ts releases it).
  const later = isFutureSchedule(when);

  // Pay per publication: an article in a paid package is approved but waits for its author to pay; paying publishes it
  // (on the chosen date, if there is one). Nothing is public and nobody is told until then.
  if (await articleAwaitsPayment({ id: articleId, publishFeeCents: existing.publishFeeCents })) {
    const held = await prisma.article.updateMany({
      where: { id: articleId, status: REVIEWABLE },
      data: { status: "approved", verified: true, scheduledAt: later ? when : null, publishedAt: null },
    });
    if (held.count === 0) return { error: NOT_WAITING };
    await prisma.notification.create({
      data: {
        userId: existing.authorId,
        type: "publish",
        text: `Your article "${existing.title}" was approved. Pay ${formatAud(existing.publishFeeCents ?? 0)} in Submit Article to publish it${later ? ` on ${when.toLocaleDateString("en-AU")}` : ""}.`,
      },
    });
    await recordStaffAction(await staffActor(editor), "article.approve_awaiting_payment", { type: "article", id: articleId }, existing.title);
    revalidatePath("/editorial");
    revalidatePath("/submit-article");
    return { ok: true };
  }

  // Claim the article: only one that is still in review can be published, so a rejected, taken-down or draft
  // article can't be published by id, and two editors (or a double click) can't publish and notify twice.
  const claimed = await prisma.article.updateMany({
    where: { id: articleId, status: REVIEWABLE },
    data: later
      ? { status: "scheduled", verified: true, scheduledAt: when, publishedAt: null }
      : { status: "published", verified: true, publishedAt: new Date(), scheduledAt: null },
  });
  if (claimed.count === 0) return { error: NOT_WAITING };

  if (!later) await announcePublished(articleId);
  await recordStaffAction(await staffActor(editor), later ? "article.schedule" : "article.publish", { type: "article", id: articleId }, later ? `${existing.title} · for ${when.toISOString()}` : existing.title);

  revalidatePath("/editorial");
  revalidatePath("/explore");
  return { ok: true };
}

/** Send a submission back to the author with revision notes. */
export async function requestRevisions(articleId: string, note: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const text = note.trim().slice(0, MAX_NOTE);
  if (!text) return { error: "Write the revision notes first." };

  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { title: true, authorId: true },
  });
  if (!article) return { error: "Article not found." };
  // The note is signed with the editor's own name from their account, never a name sent by the browser.
  const me = await prisma.user.findUnique({ where: { id: editor.id }, select: { displayName: true } });

  const done = await prisma.$transaction(async (tx) => {
    // Only an article in review: this must never quietly unpublish a live one.
    const claimed = await tx.article.updateMany({ where: { id: articleId, status: REVIEWABLE }, data: { status: "changes_requested" } });
    if (claimed.count === 0) return false;
    await tx.revision.create({
      data: { articleId, editorId: editor.id, note: me?.displayName ? `[${me.displayName}] ${text}` : text },
    });
    await tx.notification.create({
      data: {
        userId: article.authorId,
        type: "revision",
        text: `Your article "${article.title}" requires revisions: ${text.slice(0, 120)}${text.length > 120 ? "…" : ""}`,
      },
    });
    return true;
  });
  if (!done) return { error: NOT_WAITING };
  await recordStaffAction({ id: editor.id, name: me?.displayName ?? "Unknown", role: editor.role }, "article.request_changes", { type: "article", id: articleId }, `${article.title} · ${text}`);

  revalidatePath("/editorial");
  revalidatePath("/author-dashboard");
  return { ok: true };
}

/** Reject a submission outright, with a reason the author can see and appeal. */
export async function rejectSubmission(articleId: string, reason: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const text = reason.trim().slice(0, MAX_NOTE);
  if (!text) return { error: "Write a reason first." };

  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { title: true, authorId: true },
  });
  if (!article) return { error: "Article not found." };

  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.article.updateMany({ where: { id: articleId, status: REVIEWABLE }, data: { status: "rejected" } });
    if (claimed.count === 0) return false;
    await tx.revision.create({ data: { articleId, editorId: editor.id, note: text } });
    await tx.notification.create({
      data: {
        userId: article.authorId,
        type: "rejected",
        text: `Your article "${article.title}" was rejected: ${text.slice(0, 120)}${text.length > 120 ? "…" : ""} You can appeal this decision from your dashboard.`,
      },
    });
    return true;
  });
  if (!done) return { error: NOT_WAITING };
  await recordStaffAction(await staffActor(editor), "article.reject", { type: "article", id: articleId }, `${article.title} · ${text}`);

  revalidatePath("/editorial");
  revalidatePath("/author-dashboard");
  return { ok: true };
}
