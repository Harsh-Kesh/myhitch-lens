import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { acceptanceCounts } from "@/lib/legalDocs";

export const dynamic = "force-dynamic";

/** How many accounts accepted each version of NexBoard's legal documents (contract legal_acceptances_v1). Counts only, never who. */
export async function GET(request: Request) {
  return nexboardGet(request, "legal/acceptances", async () => {
    const data = await acceptanceCounts();
    return okJson("legal_acceptances_v1", data, { platform: "lens", meta: { total: data.items.length } });
  });
}
