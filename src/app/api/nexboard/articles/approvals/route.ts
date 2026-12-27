import { publishingGateOn } from "@/lib/editorialDecisions";
import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { APPROVAL_STATUSES, articleApprovals, type ApprovalStatus } from "@/lib/nexboardPublishing";

export const dynamic = "force-dynamic";

/**
 * Submitted articles for MYHitch NexBoard to decide before they are published (contract lens_article_approvals_v1,
 * NexBoard plan 13zz74), oldest first, at most 200 (meta.total counts them all). ?status=in_review (the default), or
 * awaiting_payment for approved articles whose author has not paid yet. A company's own articles are not listed: the
 * company reviews those.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "article approvals", async (params) => {
    const status = params.get("status") ?? "in_review";
    if (!(APPROVAL_STATUSES as readonly string[]).includes(status)) return badRequest(`status must be one of ${APPROVAL_STATUSES.join(", ")}.`);
    const { items, total } = await articleApprovals(status as ApprovalStatus);
    return okJson("lens_article_approvals_v1", items, { platform: "lens", meta: { count: items.length, total, status, gate: publishingGateOn() ? "on" : "off" } });
  });
}
