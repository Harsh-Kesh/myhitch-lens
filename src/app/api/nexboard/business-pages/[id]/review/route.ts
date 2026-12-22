import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { decideBusinessPageForNexboard } from "@/lib/nexboardBusiness";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";

const MAX_REASONS = 10;
const MAX_REASON = 300;

/**
 * MYHitch NexBoard's decision on one company's Business magazine pages (NexBoard plan 13zz71).
 * Body { "status": "approved" | "rejected", "reasons": ["..."], "fingerprint": "..." }: at most 10 reasons of at most
 * 300 characters, and a rejection needs at least one. Rejecting sends the pages back to the company as changes
 * requested, with the reasons. fingerprint (optional) is the design's fingerprint from the list; a decision on an
 * older version is refused with 409. Safe to repeat.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "business page (review)", async (raw) => {
    const body = (raw && typeof raw === "object" ? raw : {}) as { status?: unknown; reasons?: unknown; fingerprint?: unknown };
    const problems: string[] = [];
    const status = body.status;
    if (status !== "approved" && status !== "rejected") problems.push('status must be "approved" or "rejected".');
    if (body.fingerprint !== undefined && typeof body.fingerprint !== "string") problems.push("fingerprint must be text.");
    let reasons: string[] = [];
    if (body.reasons !== undefined && !Array.isArray(body.reasons)) problems.push("reasons must be a list of text.");
    else if (Array.isArray(body.reasons)) {
      if (body.reasons.length > MAX_REASONS) problems.push(`reasons takes at most ${MAX_REASONS} entries.`);
      body.reasons.forEach((r, i) => {
        if (typeof r !== "string") problems.push(`reasons[${i}] must be text.`);
        else if (r.trim().length > MAX_REASON) problems.push(`reasons[${i}] must be at most ${MAX_REASON} characters.`);
      });
      reasons = body.reasons.filter((r): r is string => typeof r === "string").map((r) => r.trim()).filter(Boolean);
    }
    if (status === "rejected" && reasons.length === 0) problems.push("A rejection needs at least one reason.");
    if (problems.length) return problemsJson("The decision is not valid.", problems);
    const result = await decideBusinessPageForNexboard(id, status as "approved" | "rejected", reasons, typeof body.fingerprint === "string" ? body.fingerprint : null);
    if (result.status < 300 && result.body.notified) await recordStaffAction(NEXBOARD_ACTOR, "nexboard.business_page_review", { type: "business_magazine_page", id }, [status as string, ...reasons].join(" · "));
    return statusJson(result.body, result.status);
  });
}
