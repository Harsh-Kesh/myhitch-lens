"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { savePageDesign, setUpBusiness, submitPage, withdrawPage } from "@/lib/businessMagazine";
import type { BusinessPageStatus } from "@/generated/prisma/client";
import type { PageDesign } from "@/lib/businessPageDesign";

export type StudioResult = { error: string } | { ok: true; design?: PageDesign; status?: BusinessPageStatus };

/**
 * The signed-in account, or the error to show. Company accounts and authors who own a company (MYHitch hub, or set up
 * from their own Lens Business plan) both get here; who may edit is checked in lib/businessMagazine.ts.
 */
async function member(): Promise<{ id: string } | { error: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in again." };
  if (session.user.role === "editor" || session.user.role === "admin") return { error: "Lens staff accounts don't have a company page." };
  if (await isSuspended(session.user.id)) return { error: "Your account is suspended." };
  return { id: session.user.id };
}

export async function saveMagazinePage(design: unknown): Promise<StudioResult> {
  const who = await member();
  if ("error" in who) return who;
  const result = await savePageDesign(who.id, design);
  if ("error" in result) return result;
  revalidatePath("/company/magazine-page");
  return { ok: true, design: result.design, status: result.status };
}

export async function sendMagazinePage(design: unknown): Promise<StudioResult> {
  const who = await member();
  if ("error" in who) return who;
  const result = await submitPage(who.id, design);
  if ("error" in result) return result;
  revalidatePath("/company/magazine-page");
  revalidatePath("/magazine/business");
  return { ok: true, design: result.design, status: "submitted" };
}

export async function withdrawMagazinePage(): Promise<StudioResult> {
  const who = await member();
  if ("error" in who) return who;
  const result = await withdrawPage(who.id);
  if ("error" in result) return result;
  revalidatePath("/company/magazine-page");
  revalidatePath("/magazine/business");
  return { ok: true, status: "draft" };
}

/** A Lens Business subscriber without a company sets one up, so their magazine page has a home. */
export async function setUpMagazineBusiness(name: string): Promise<{ error: string } | { ok: true }> {
  const who = await member();
  if ("error" in who) return who;
  const result = await setUpBusiness(who.id, typeof name === "string" ? name : "");
  if ("error" in result) return result;
  revalidatePath("/company/magazine-page");
  revalidatePath("/author-dashboard");
  revalidatePath("/", "layout");
  return { ok: true };
}
