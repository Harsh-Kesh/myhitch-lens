import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { decideOpportunity } from "@/lib/nexboardExchange";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";

const MAX_REASONS = 10;
const MAX_REASON = 300;

/**
 * MYHitch NexBoard's decision on one Exchange Hub submission (contract 13zz11, Part 2).
 * Body { "status": "approved" | "rejected", "reasons": ["..."] }: at most 10 reasons of at most 300 characters,
 * and a rejection needs at least one. Approving sends it to Lens's editors; rejecting returns the article to
 * normal review and tells the writer the reasons. Safe to repeat.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "exchange opportunity (review)", async (raw) => {
    const body = (raw && typeof raw === "object" ? raw : {}) as { status?: unknown; reasons?: unknown };
    const problems: string[] = [];
    const status = body.status;
    if (status !== "approved" && status !== "rejected") problems.push('status must be "approved" or "rejected".');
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
    const result = await decideOpportunity(id, status as "approved" | "rejected", reasons);
    if (result.status < 300) await recordStaffAction(NEXBOARD_ACTOR, "nexboard.exchange_review", { type: "exchange_opportunity", id }, [status as string, ...reasons].join(" · "));
    return statusJson(result.body, result.status);
  });
}
