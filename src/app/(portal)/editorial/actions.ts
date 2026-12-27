"use server";

import { auth } from "@/auth";
import { approveSubmission, DECIDED_IN_NEXBOARD, publishingGateOn, returnSubmission } from "@/lib/editorialDecisions";
import { staffActor } from "@/lib/staffAudit";

export type ActionResult = { error: string } | { ok: true };

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) {
    throw new Error("Not authorized");
  }
  return staffActor(session.user);
}

const result = (r: { ok: true } | { error: string }): ActionResult => ("error" in r ? { error: r.error } : { ok: true });

/** Approve a submission and make it live (optionally at a chosen date), or, in a paid package, ready to be paid for. */
export async function approveAndPublish(articleId: string, scheduleISO?: string): Promise<ActionResult> {
  const editor = await requireEditor();
  if (publishingGateOn()) return { error: DECIDED_IN_NEXBOARD };
  return result(await approveSubmission(articleId, editor, scheduleISO ? new Date(scheduleISO) : undefined));
}

/** Send a submission back to the author with revision notes. */
export async function requestRevisions(articleId: string, note: string): Promise<ActionResult> {
  const editor = await requireEditor();
  if (publishingGateOn()) return { error: DECIDED_IN_NEXBOARD };
  return result(await returnSubmission(articleId, editor, "request_changes", note));
}

/** Reject a submission outright, with a reason the author can see and appeal. */
export async function rejectSubmission(articleId: string, reason: string): Promise<ActionResult> {
  const editor = await requireEditor();
  if (publishingGateOn()) return { error: DECIDED_IN_NEXBOARD };
  return result(await returnSubmission(articleId, editor, "reject", reason));
}
