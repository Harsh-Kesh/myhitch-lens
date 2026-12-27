import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { decideArticleForNexboard, parsePublishingDecision } from "@/lib/nexboardPublishing";

/**
 * MYHitch NexBoard's decision on a submitted article, before publication (NexBoard plan 13zz74). Body
 * { "decision": "approve" | "request_changes" | "reject", "reasons": ["..."], "publishAt": "..." }. Approving an article in
 * a paid package leaves it waiting for its author to pay; any other is published, or scheduled for publishAt. 409 when
 * the article is no longer waiting. Safe to repeat.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "article (approval)", async (raw) => {
    const p = parsePublishingDecision(raw, true);
    if (!p.ok) return problemsJson("The decision is not valid.", p.problems);
    const r = await decideArticleForNexboard(id, p.value.decision, p.value.reasons, p.value.publishAt);
    return statusJson(r.body, r.status);
  });
}
