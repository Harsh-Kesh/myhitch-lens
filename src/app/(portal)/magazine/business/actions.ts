"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { releaseIssue, reviewPage } from "@/lib/businessMagazine";
import { businessGateOn } from "@/lib/nexboardBusiness";

export type ReviewResult = { error: string } | { ok: true };

async function staff(): Promise<{ id: string } | null> {
  const session = await auth();
  return session?.user && ["editor", "admin"].includes(session.user.role) ? { id: session.user.id } : null;
}

function refresh() {
  revalidatePath("/magazine/business");
  revalidatePath("/issues/business");
  revalidatePath("/company/magazine-page");
}

export async function decideBusinessPage(pageId: string, decision: "approve" | "changes", note: string): Promise<ReviewResult> {
  const who = await staff();
  if (!who) return { error: "Only MYHitch editors can review pages." };
  if (typeof pageId !== "string" || (decision !== "approve" && decision !== "changes")) return { error: "Unknown request." };
  if (businessGateOn()) return { error: "MYHitch approves these pages in NexBoard." };
  const result = await reviewPage(who.id, pageId, decision, typeof note === "string" ? note : "");
  if ("error" in result) return result;
  refresh();
  return { ok: true };
}

export async function releaseBusinessIssue(month: string, title: string): Promise<ReviewResult> {
  const who = await staff();
  if (!who) return { error: "Only MYHitch editors can release an issue." };
  const result = await releaseIssue(who.id, month, typeof title === "string" ? title : "");
  if ("error" in result) return result;
  refresh();
  return { ok: true };
}
