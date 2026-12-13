import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { listAcademicRequests } from "@/lib/academic";

export const dynamic = "force-dynamic";

const STATUSES = ["pending", "approved", "rejected"] as const;

/**
 * Lens Academic requests for MYHitch NexBoard to review, newest first (at most 500).
 * ?status=pending|approved|rejected narrows the list; leave it out for every request. Same key as every NexBoard route.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "academic requests", async (params) => {
    const raw = params.get("status");
    if (raw && !(STATUSES as readonly string[]).includes(raw)) return badRequest('status must be "pending", "approved" or "rejected".');
    const rows = await listAcademicRequests((raw as (typeof STATUSES)[number] | null) ?? null);
    return okJson("academic_requests_v1", rows, { platform: "lens", meta: { count: rows.length, status: raw ?? "all" } });
  });
}
