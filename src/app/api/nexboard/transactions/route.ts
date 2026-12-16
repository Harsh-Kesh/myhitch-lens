import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { loadTransactions } from "@/lib/nexboardRevenue";
import { parsePaging, sinceSorted } from "@/lib/nexboardRevenueRules";

export const dynamic = "force-dynamic";

/** Every movement of money on Lens, for NexBoard's revenue ledger (contract transactions_v1). ?since&limit&offset, oldest first by recordedAt, then id. */
export async function GET(request: Request) {
  return nexboardGet(request, "transactions", async (params) => {
    const p = parsePaging(params, true);
    if (!p.ok) return badRequest(p.error);
    const rows = sinceSorted(await loadTransactions(), p.value.since);
    const { since, limit, offset } = p.value;
    return okJson("transactions_v1", rows.slice(offset, offset + limit), { platform: "lens", meta: { total: rows.length, limit, offset, since, currency: "AUD" } });
  });
}
