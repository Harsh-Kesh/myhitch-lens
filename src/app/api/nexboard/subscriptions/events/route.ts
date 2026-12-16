import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { loadSubscriptionEvents } from "@/lib/nexboardRevenue";
import { parsePaging, sinceSorted } from "@/lib/nexboardRevenueRules";

export const dynamic = "force-dynamic";

/** Every change to a Lens plan subscription, as the database trigger recorded it (contract subscription_events_v1). ?since&limit&offset. */
export async function GET(request: Request) {
  return nexboardGet(request, "subscriptions/events", async (params) => {
    const p = parsePaging(params, true);
    if (!p.ok) return badRequest(p.error);
    const rows = sinceSorted(await loadSubscriptionEvents(), p.value.since);
    const { since, limit, offset } = p.value;
    return okJson("subscription_events_v1", rows.slice(offset, offset + limit), { platform: "lens", meta: { total: rows.length, limit, offset, since } });
  });
}
