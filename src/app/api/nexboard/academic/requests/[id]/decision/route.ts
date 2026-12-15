import { NextResponse } from "next/server";
import { logCall } from "@/lib/nexboardApi";
import { nexboardDenied } from "@/lib/nexboardReview";
import { decideAcademicRequest } from "@/lib/academic";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";

const MAX_NOTE = 500;

/**
 * MYHitch NexBoard's decision on one Lens Academic request. Body { "decision": "approved" | "rejected", "note"?: string }.
 * "approved" turns Lens Academic on for the institution's email domain and the account that sent the request;
 * "rejected" turns it off (it also revokes an earlier approval). The note is shown to the requester on a rejection.
 *
 * Optional "previous": the request's status when the reviewer decided ("pending" | "approved" | "rejected"). If the
 * request has moved on since, nothing changes and the answer is 409, so a late retry can't undo a newer decision.
 * Sending the same decision again changes nothing (it never brings back an institution revoked since).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const done = (res: NextResponse) => {
    res.headers.set("cache-control", "no-store");
    logCall("academic request (decision)", res.status, startedAt, request);
    return res;
  };
  const denied = nexboardDenied(request);
  if (denied) return done(denied);
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { decision?: unknown; note?: unknown; previous?: unknown } | null;
  const decision = body?.decision;
  if (decision !== "approved" && decision !== "rejected")
    return done(NextResponse.json({ error: 'decision must be "approved" or "rejected".' }, { status: 400 }));
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) || null : null;
  const previous = body?.previous;
  if (previous !== undefined && previous !== "pending" && previous !== "approved" && previous !== "rejected")
    return done(NextResponse.json({ error: 'previous must be "pending", "approved" or "rejected".' }, { status: 400 }));
  try {
    const row = await decideAcademicRequest(id, decision, note, previous);
    if (!row) return done(NextResponse.json({ error: "Request not found." }, { status: 404 }));
    if (row === "stale")
      return done(NextResponse.json({ error: "The request was decided again meanwhile. Reload it and decide again." }, { status: 409 }));
    await recordStaffAction(NEXBOARD_ACTOR, "nexboard.academic_decision", { type: "academic_request", id }, [decision, note].filter(Boolean).join(" · "));
    return done(NextResponse.json({ ok: true, data: row }));
  } catch (e) {
    console.error("NexBoard academic decision failed", e);
    return done(NextResponse.json({ error: "Lens could not save the decision just now." }, { status: 500 }));
  }
}
