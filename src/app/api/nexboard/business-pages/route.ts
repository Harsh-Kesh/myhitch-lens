import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { BUSINESS_PAGE_STATUSES, businessGateOn, businessPagesForNexboard } from "@/lib/nexboardBusiness";

export const dynamic = "force-dynamic";

/**
 * Lens Business companies' magazines for MYHitch NexBoard to approve (contract lens_business_pages_v1, NexBoard plan 13zz71),
 * newest first, at most 500. One entry is one issue of a company's magazine. ?status= narrows the list to one status
 * (submitted, changes_requested or approved); leave it out for every issue a company has sent. Drafts are never listed.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "business pages", async (params) => {
    const raw = params.get("status");
    if (raw && !(BUSINESS_PAGE_STATUSES as readonly string[]).includes(raw)) return badRequest(`status must be one of ${BUSINESS_PAGE_STATUSES.join(", ")}.`);
    const rows = await businessPagesForNexboard((raw as (typeof BUSINESS_PAGE_STATUSES)[number] | null) ?? null);
    return okJson("lens_business_pages_v1", rows, { platform: "lens", meta: { count: rows.length, status: raw ?? "all", gate: businessGateOn() ? "on" : "off" } });
  });
}
