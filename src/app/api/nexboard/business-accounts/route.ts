import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { listBusinessAccounts } from "@/lib/businessTerms";
import { parsePaging } from "@/lib/nexboardRevenueRules";

export const dynamic = "force-dynamic";

/**
 * Every business on Lens (companies and Lens Academic institutions), what it pays and the fee MYHitch takes on its
 * sales, after its own terms (contract business_accounts_v1). ?limit&offset, ordered by accountId.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "business-accounts", async (params) => {
    const p = parsePaging(params, false);
    if (!p.ok) return badRequest(p.error);
    const rows = await listBusinessAccounts();
    const { limit, offset } = p.value;
    return okJson("business_accounts_v1", rows.slice(offset, offset + limit), {
      platform: "lens",
      meta: { total: rows.length, limit, offset, termsSupported: { fee: true, subscription: true } },
    });
  });
}
