"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { deleteCommentAs, dismissCommentReportsAs } from "@/lib/comments";

export type ActionResult = { error: string } | { ok: true };

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) throw new Error("Not authorized");
  return { id: session.user.id, role: session.user.role };
}

/** Remove a reported comment (audited as comment.remove). */
export async function removeReportedComment(commentId: string): Promise<ActionResult> {
  const staff = await requireEditor();
  const res = await deleteCommentAs(staff, commentId);
  if ("error" in res) return { error: res.error };
  revalidatePath("/trust-safety");
  revalidatePath("/article");
  return { ok: true };
}

/** Keep a reported comment: its open reports are closed (audited as comment_report.dismiss). */
export async function keepReportedComment(commentId: string): Promise<ActionResult> {
  const staff = await requireEditor();
  const res = await dismissCommentReportsAs(staff, commentId);
  if ("error" in res) return res;
  revalidatePath("/trust-safety");
  return { ok: true };
}
