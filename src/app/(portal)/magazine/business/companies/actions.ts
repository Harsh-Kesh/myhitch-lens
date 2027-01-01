"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { findIssue, reviewIssue, takeDownIssue } from "@/lib/companyMagazine";
import { businessGateOn } from "@/lib/nexboardBusiness";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";

type Answer = { error: string } | { ok: true };

async function staff() {
  const session = await auth();
  return session?.user && ["editor", "admin"].includes(session.user.role) ? { id: session.user.id, role: session.user.role } : null;
}

function refresh() {
  revalidatePath("/magazine/business/companies", "layout");
  revalidatePath("/company/magazine", "layout");
  revalidatePath("/issues/companies", "layout");
}

/** Approve a company's own issue or send it back; only while NexBoard isn't the one deciding. */
export async function decideCompanyIssue(id: string, decision: "approve" | "changes", note: string): Promise<Answer> {
  const who = await staff();
  if (!who) return { error: "Only MYHitch editors can review magazines." };
  if (typeof id !== "string" || (decision !== "approve" && decision !== "changes")) return { error: "Unknown request." };
  if (businessGateOn()) return { error: "MYHitch approves these magazines in NexBoard." };
  const result = await reviewIssue(who.id, id, decision, typeof note === "string" ? note : "");
  if ("ok" in result) refresh();
  return result;
}

/** Take a published issue off the site. Lens's editors can always do this. */
export async function takeDownCompanyIssue(id: string, note: string): Promise<Answer> {
  const who = await staff();
  if (!who) return { error: "Only MYHitch editors can take a magazine down." };
  const issue = typeof id === "string" ? await findIssue(id) : null;
  if (!issue) return { error: "Issue not found." };
  const result = await takeDownIssue(who.id, id, typeof note === "string" ? note : "");
  if ("error" in result) return result;
  await recordStaffAction(await staffActor(who), "company_magazine.takedown", { type: "business_magazine_page", id }, `${issue.magazine.name} ${issue.month}: ${note.trim().slice(0, 300)}`);
  refresh();
  return { ok: true };
}
