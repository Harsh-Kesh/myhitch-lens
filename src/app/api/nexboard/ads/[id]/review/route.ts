import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { decideAdForNexboard, parsePublishingDecision } from "@/lib/nexboardPublishing";

/**
 * MYHitch NexBoard's decision on an advertisement (NexBoard plan 13zz74). Body { "decision": "approve" | "request_changes" |
 * "reject", "reasons": ["..."] }. Approving holds the issue's space for 7 days while the advertiser pays; 409 when the issue
 * is full or the booking is no longer waiting. Safe to repeat.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "ad (review)", async (raw) => {
    const p = parsePublishingDecision(raw, false);
    if (!p.ok) return problemsJson("The decision is not valid.", p.problems);
    const r = await decideAdForNexboard(id, p.value.decision, p.value.reasons);
    return statusJson(r.body, r.status);
  });
}
