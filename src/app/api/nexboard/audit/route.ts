import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { listStaffActions } from "@/lib/staffAudit";

export const dynamic = "force-dynamic";

const TARGET_TYPES = ["article", "user", "ticket", "comment", "institution", "academic_request", "invoice", "exchange_opportunity", "business_magazine_page", "ad_booking"];

/**
 * The staff audit log for NexBoard, newest first: who published, rejected, took down or suspended what in Lens, and
 * NexBoard's own decisions. ?limit= (1-200, default 50), ?before= (an ISO time: the `meta.nextBefore` of the page
 * before) pages back. ?targetType= and ?targetId= narrow it to one thing, e.g. one article's history.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "staff audit", async (params) => {
    const before = params.get("before");
    if (before && Number.isNaN(new Date(before).getTime())) return badRequest("before must be an ISO date-time.");
    const limitRaw = params.get("limit");
    const limit = limitRaw === null ? undefined : Number(limitRaw);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 200)) return badRequest("limit must be a whole number from 1 to 200.");
    const targetType = params.get("targetType");
    if (targetType && !TARGET_TYPES.includes(targetType)) return badRequest(`targetType must be one of: ${TARGET_TYPES.join(", ")}.`);
    const targetId = params.get("targetId")?.slice(0, 200) || null;
    const page = await listStaffActions({ before, limit, targetType, targetId });
    return okJson("lens_staff_audit_v1", page.rows, { platform: "lens", meta: { count: page.rows.length, nextBefore: page.nextBefore } });
  });
}
