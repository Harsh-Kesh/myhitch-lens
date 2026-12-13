import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { INSTITUTION_STATUSES, listInstitutionsForNexboard } from "@/lib/nexboardInstitutions";

export const dynamic = "force-dynamic";

/**
 * Lens Academic institutions for MYHitch NexBoard, newest first (at most 1000): plan, status, trust level, owners,
 * domains and counts. ?status=pending_owner|active|suspended|revoked narrows the list.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "academic institutions", async (params) => {
    const raw = params.get("status");
    if (raw && !(INSTITUTION_STATUSES as readonly string[]).includes(raw)) {
      return badRequest('status must be "pending_owner", "active", "suspended" or "revoked".');
    }
    const rows = await listInstitutionsForNexboard((raw as (typeof INSTITUTION_STATUSES)[number] | null) ?? null);
    return okJson("lens_academic_institutions_v1", rows, { platform: "lens", meta: { count: rows.length, status: raw ?? "all" } });
  });
}
