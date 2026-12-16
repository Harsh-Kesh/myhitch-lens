import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { loadSubscriptions } from "@/lib/nexboardRevenue";
import { parsePaging } from "@/lib/nexboardRevenueRules";

export const dynamic = "force-dynamic";

/** The current state of every paid Lens plan subscription (contract subscriptions_v1). ?limit&offset, ordered by id. */
export async function GET(request: Request) {
  return nexboardGet(request, "subscriptions", async (params) => {
    const p = parsePaging(params, false);
    if (!p.ok) return badRequest(p.error);
    const rows = await loadSubscriptions();
    const { limit, offset } = p.value;
    return okJson("subscriptions_v1", rows.slice(offset, offset + limit), { platform: "lens", meta: { total: rows.length, limit, offset } });
  });
}
