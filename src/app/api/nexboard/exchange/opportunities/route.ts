import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { OPPORTUNITY_STATUSES, opportunitiesForNexboard } from "@/lib/nexboardExchange";

export const dynamic = "force-dynamic";

/**
 * Exchange Hub submissions for MYHitch NexBoard to approve (contract 13zz11, Part 2), newest first, at most 500.
 * ?status= narrows the list to one status; leave it out for every opportunity.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "exchange opportunities", async (params) => {
    const raw = params.get("status");
    if (raw && !(OPPORTUNITY_STATUSES as readonly string[]).includes(raw))
      return badRequest(`status must be one of ${OPPORTUNITY_STATUSES.join(", ")}.`);
    const rows = await opportunitiesForNexboard((raw as (typeof OPPORTUNITY_STATUSES)[number] | null) ?? null);
    return okJson("lens_exchange_opportunities_v1", rows, { platform: "lens", meta: { count: rows.length, status: raw ?? "all" } });
  });
}
