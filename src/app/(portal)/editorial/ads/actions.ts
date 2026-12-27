"use server";

import { auth } from "@/auth";
import { decideAdvertisement, DECIDED_IN_NEXBOARD, publishingGateOn, type Decision } from "@/lib/editorialDecisions";
import { staffActor } from "@/lib/staffAudit";

export type AdDecision = { ok: true } | { error: string };

async function decide(bookingId: string, decision: Decision, note?: string): Promise<AdDecision> {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) throw new Error("Not authorized");
  if (publishingGateOn()) return { error: DECIDED_IN_NEXBOARD };
  const r = await decideAdvertisement(bookingId, await staffActor(session.user), decision, note);
  return "error" in r ? { error: r.error } : { ok: true };
}

/** Approve an ad: its space is held while the advertiser pays. */
export async function approveAd(bookingId: string): Promise<AdDecision> {
  return decide(bookingId, "approve");
}

/** Send an ad back for changes, or reject it, with a note the advertiser sees. */
export async function decideAd(bookingId: string, decision: "changes_requested" | "rejected", note: string): Promise<AdDecision> {
  return decide(bookingId, decision === "rejected" ? "reject" : "request_changes", note);
}
