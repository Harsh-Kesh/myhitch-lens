"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { completeWelcome } from "@/lib/studentSignIn";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Finish the first-sign-in welcome (joining through the student invitation when there is one). */
export async function finishStudentWelcome(input: {
  displayName: unknown;
  departmentId: unknown;
  studyLevel: unknown;
  agreed: unknown;
  inviteId: unknown;
}): Promise<{ ok: true } | { error: string }> {
  const session = await auth();
  if (!session?.user?.id) return { error: "Please sign in again." };
  const r = await completeWelcome(session.user.id, {
    displayName: str(input.displayName, 200),
    departmentId: str(input.departmentId, 100) || null,
    studyLevel: str(input.studyLevel, 40) || null,
    agreed: input.agreed === true,
    inviteId: str(input.inviteId, 100) || null,
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/", "layout");
  return { ok: true };
}
