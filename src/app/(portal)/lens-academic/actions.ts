"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { normalizeOrcid } from "@/lib/orcid";
import { markContactsRead } from "@/lib/researchContact";

/** Saves (or clears) the signed-in author's ORCID iD. Typed in by hand, so it isn't marked as verified by ORCID. */
export async function saveOrcid(raw: string): Promise<{ ok: true } | { error: string }> {
  const session = await auth();
  if (!session?.user?.id) return { error: "Please sign in." };
  const text = String(raw ?? "").slice(0, 100).trim();
  const orcidId = text ? normalizeOrcid(text) : null;
  if (text && !orcidId) return { error: "That isn't a valid ORCID iD. It looks like 0000-0002-1825-0097." };
  const current = await prisma.profile.findUnique({ where: { userId: session.user.id }, select: { orcidId: true, orcidVerifiedAt: true } });
  const keepVerified = current?.orcidId === orcidId ? current?.orcidVerifiedAt ?? null : null;
  await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: { orcidId, orcidVerifiedAt: keepVerified },
    create: { userId: session.user.id, orcidId },
  });
  revalidatePath("/lens-academic");
  return { ok: true };
}

export async function markIndustryInterestRead(): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) return;
  await markContactsRead(session.user.id);
  revalidatePath("/lens-academic");
}
