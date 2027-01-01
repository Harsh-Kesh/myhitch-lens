"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { setUpBusiness } from "@/lib/businessMagazine";
import { deleteDraftIssue, publishIssue, saveMagazineName, startIssue, withdrawIssue } from "@/lib/companyMagazine";

/** The company's own magazine. Who may do what is checked in lib/companyMagazine.ts; saving an issue is a route (api/company/magazine). */

type Answer = { error: string } | { ok: true };

async function member(): Promise<{ id: string } | { error: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in again." };
  if (session.user.role === "editor" || session.user.role === "admin") return { error: "Lens staff accounts don't have a company magazine." };
  if (await isSuspended(session.user.id)) return { error: "Your account is suspended." };
  return { id: session.user.id };
}

function refresh() {
  revalidatePath("/company/magazine", "layout");
  revalidatePath("/issues/companies", "layout");
  revalidatePath("/magazine/business/companies", "layout");
}

/** A Lens Business subscriber without a company sets one up, so their magazine has a home. */
export async function setUpMagazineBusiness(name: string): Promise<Answer> {
  const who = await member();
  if ("error" in who) return who;
  const result = await setUpBusiness(who.id, typeof name === "string" ? name : "");
  if ("ok" in result) revalidatePath("/", "layout");
  return result;
}

export async function nameMagazine(name: string): Promise<Answer> {
  const who = await member();
  if ("error" in who) return who;
  const result = await saveMagazineName(who.id, name);
  if ("ok" in result) refresh();
  return result;
}

export async function startMagazineIssue(month: string, copyLast: boolean): Promise<{ error: string } | { ok: true; month: string }> {
  const who = await member();
  if ("error" in who) return who;
  const result = await startIssue(who.id, month, copyLast === true);
  if ("ok" in result) refresh();
  return result;
}

export async function deleteMagazineIssue(id: string): Promise<Answer> {
  const who = await member();
  if ("error" in who) return who;
  const result = await deleteDraftIssue(who.id, String(id));
  if ("ok" in result) refresh();
  return result;
}

export async function withdrawMagazineIssue(id: string): Promise<Answer> {
  const who = await member();
  if ("error" in who) return who;
  const result = await withdrawIssue(who.id, String(id));
  if ("ok" in result) refresh();
  return result;
}

export async function publishMagazineIssue(id: string): Promise<Answer> {
  const who = await member();
  if ("error" in who) return who;
  const result = await publishIssue(who.id, String(id));
  if ("ok" in result) refresh();
  return result;
}
