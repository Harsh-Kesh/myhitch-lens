import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { ticketsForNexboard } from "@/lib/institutionSupport";

export const dynamic = "force-dynamic";

const STATUSES = ["open", "answered", "closed"] as const;

/** Institution support tickets for NexBoard: priority first, then the longest waiting. ?status= and ?institutionId= narrow it. */
export async function GET(request: Request) {
  return nexboardGet(request, "academic tickets", async (params) => {
    const status = params.get("status");
    if (status && !(STATUSES as readonly string[]).includes(status)) return badRequest('status must be "open", "answered" or "closed".');
    const institutionId = params.get("institutionId")?.slice(0, 100) || null;
    const rows = await ticketsForNexboard((status as (typeof STATUSES)[number] | null) ?? null, institutionId);
    return okJson("lens_academic_tickets_v1", rows, { platform: "lens", meta: { count: rows.length, status: status ?? "all" } });
  });
}
