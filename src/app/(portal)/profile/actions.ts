"use server";

import { revalidatePath } from "next/cache";

import { auth, signOut } from "@/auth";
import { DELETE_CONFIRMATION, deleteAccount } from "@/lib/accountData";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import { prisma } from "@/lib/prisma";
import { setAvatarFor, updateProfileFor, type ProfileUpdateResult as UpdateResult } from "@/lib/profile";

export type ActionResult = { error: string } | { ok: true };
export type ProfileUpdateResult = UpdateResult;

async function requireUser() {
  const session = await auth();
  if (!session?.user) throw new Error("Not signed in");
  return session.user;
}

export async function updateProfile(input: {
  displayName: string;
  bio: string;
  website: string;
  country: string;
  abn: string;
}): Promise<ProfileUpdateResult> {
  const user = await requireUser();
  if (await isSuspended(user.id)) return { error: SUSPENDED_MESSAGE };
  const result = await updateProfileFor(user.id, input);
  if ("error" in result) return result;

  revalidatePath("/profile", "layout");
  return result;
}

/** Email me my Lens updates (the bell's notifications), or stop. */
export async function setNotificationEmails(on: boolean): Promise<ActionResult> {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { notificationEmails: on === true } });
  revalidatePath("/profile");
  return { ok: true };
}

/**
 * Deletes the signed-in account (lib/accountData.ts) once the person typed the confirmation phrase, then signs them
 * out. Returns what to do first when something still blocks it (money in the wallet, a paid plan, ...).
 */
export async function deleteMyAccount(confirmation: string): Promise<{ error: string; blockers?: string[] }> {
  const user = await requireUser();
  if (String(confirmation ?? "").trim() !== DELETE_CONFIRMATION) return { error: `Type ${DELETE_CONFIRMATION} to confirm.` };
  const res = await deleteAccount(user.id);
  if (!res.ok) return { error: "Your account can't be deleted yet.", blockers: res.blockers };
  await signOut({ redirectTo: "/?account=deleted" });
  return { error: "Signed out." }; // not reached: signOut redirects
}

/** Persists the URL of a photo already uploaded via /api/upload. */
export async function updateAvatar(avatarUrl: string): Promise<ActionResult> {
  const user = await requireUser();
  if (await isSuspended(user.id)) return { error: SUSPENDED_MESSAGE };
  const result = await setAvatarFor(user.id, avatarUrl);
  if ("error" in result) return result;

  revalidatePath("/", "layout");
  return { ok: true };
}
