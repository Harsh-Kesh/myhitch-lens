import { badRequest, nexboardGet, okJson, parseCountsRange } from "@/lib/nexboardApi";
import { COUNT_MEASURES, lensCounts } from "@/lib/nexboardLens";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Accounts opened per Sydney day, for NexBoard's sales targets (contract counts_v1). ?from&to, default the last 30 days. */
export async function GET(request: Request) {
  return nexboardGet(request, "counts", async (params) => {
    const range = parseCountsRange(params);
    if (!range.ok) return badRequest(range.error);
    return okJson("counts_v1", await lensCounts(prisma, range.value), { platform: "lens", range: range.value, meta: { measures: COUNT_MEASURES } });
  });
}
