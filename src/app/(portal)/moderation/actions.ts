"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";
import { decideTakedownAppeal, dismissCopyrightReport, takedownArticle } from "@/lib/takedowns";

export type ActionResult = { error: string } | { ok: true };

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) {
    throw new Error("Not authorized");
  }
  return session.user;
}

/** Uphold a copyright report: unpublish the article, strike the author, close the ticket. */
export async function removeArticle(ticketId: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const r = await takedownArticle(ticketId);
  if ("error" in r) return r;
  await recordStaffAction(await staffActor(editor), "report.takedown", { type: "ticket", id: ticketId }, `${r.title ?? r.articleId} (article ${r.articleId})`);

  revalidatePath("/trust-safety");
  revalidatePath("/explore");
  revalidatePath("/author-dashboard");
  return { ok: true };
}

/** Dismiss a copyright report as unfounded. */
export async function dismissReport(ticketId: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const r = await dismissCopyrightReport(ticketId);
  if ("error" in r) return r;
  await recordStaffAction(await staffActor(editor), "report.dismiss", { type: "ticket", id: ticketId }, r.subject);
  revalidatePath("/trust-safety");
  return { ok: true };
}

/** Editor decides a pending appeal: reinstate the article, or uphold the takedown. */
export async function resolveAppeal(ticketId: string, decision: "uphold" | "reinstate"): Promise<ActionResult> {
  const editor = await requireEditor();
  const r = await decideTakedownAppeal(ticketId, decision);
  if ("error" in r) return r;
  await recordStaffAction(await staffActor(editor), decision === "reinstate" ? "appeal.reinstate" : "appeal.deny", { type: "ticket", id: ticketId }, `${r.title} (article ${r.articleId})`);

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
