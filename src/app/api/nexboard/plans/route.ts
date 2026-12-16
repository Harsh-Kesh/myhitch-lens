import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { plansCatalogue } from "@/lib/academicPlans";

export const dynamic = "force-dynamic";

/**
 * NexBoard's Commercial section reads Lens's plans here (contract plans_v1, NexBoard plans 13zz14, 13zz18 and 13zz40):
 * the standard's catalogue (catalogueVersion, items, promoCodes, switchable) plus the older { version, fees,
 * items[].group/charge/changeable } NexBoard's first Lens reader uses. Lens Academic plans are changeable through
 * POST plans/changes; Lens's own subscription plans are listed read only.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "plans", async () => {
    const { data, meta } = await plansCatalogue();
    return okJson("plans_v1", data, { platform: "lens", meta });
  });
}
