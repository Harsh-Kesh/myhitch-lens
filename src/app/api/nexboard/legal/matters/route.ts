import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { parseMattersQuery, selectMatters } from "@/lib/legalMatterRules";
import { allMatters } from "@/lib/legalMatters";

export const dynamic = "force-dynamic";

/**
 * Lens's legal matters for MYHitch Legal (contract legal_matters_v1): copyright claims, counter-notices and comment
 * reports. ?status=open|all (all adds those closed in the last 90 days), since, limit, offset. No personal details.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "legal/matters", async (params) => {
    const q = parseMattersQuery(params);
    if (!q.ok) return badRequest(q.error);
    const rows = selectMatters(await allMatters(), q.value);
    const { limit, offset } = q.value;
    return okJson("legal_matters_v1", { items: rows.slice(offset, offset + limit) }, { platform: "lens", meta: { total: rows.length, limit, offset } });
  });
}
