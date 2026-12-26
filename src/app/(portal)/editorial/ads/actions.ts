"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { decideAdBooking } from "@/lib/adBookings";
import { AD_HOLD_DAYS } from "@/lib/adCatalog";
import { prisma } from "@/lib/prisma";
import { approveAdBooking } from "@/lib/publicationOrders";
import { recordStaffAction, staffActor } from "@/lib/staffAudit";

export type AdDecision = { ok: true } | { error: string };

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) throw new Error("Not authorized");
  return session.user;
}

/** Approve an ad: its space is held while the advertiser pays. */
export async function approveAd(bookingId: string): Promise<AdDecision> {
  const editor = await requireEditor();
  const r = await approveAdBooking(bookingId, editor.id);
  if ("error" in r) return r;
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { userId: true, brand: true } });
  if (b) {
    await prisma.notification.create({
      data: { userId: b.userId, type: "system", text: `Your ad for ${b.brand} was approved. Pay within ${AD_HOLD_DAYS} days in Advertise to keep the space.` },
    });
    await recordStaffAction(await staffActor(editor), "ad.approve", { type: "ad_booking", id: bookingId }, b.brand);
  }
  revalidatePath("/editorial/ads");
  return { ok: true };
}

/** Send an ad back for changes, or reject it, with a note the advertiser sees. */
export async function decideAd(bookingId: string, decision: "changes_requested" | "rejected", note: string): Promise<AdDecision> {
  const editor = await requireEditor();
  const r = await decideAdBooking(bookingId, editor.id, decision, note);
  if ("error" in r) return { error: r.error };
  if (r.userId) {
    await prisma.notification.create({
      data: {
        userId: r.userId,
        type: "system",
        text: decision === "rejected" ? `Your ad for ${r.brand} wasn't approved. See the note in Advertise.` : `MYHitch asked for changes to your ad for ${r.brand}. See Advertise.`,
      },
    });
  }
  await recordStaffAction(await staffActor(editor), decision === "rejected" ? "ad.reject" : "ad.request_changes", { type: "ad_booking", id: bookingId }, r.brand ?? bookingId);
  revalidatePath("/editorial/ads");
  return { ok: true };
}
