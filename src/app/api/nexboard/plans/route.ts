import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { plansCatalogue } from "@/lib/academicPlans";

export const dynamic = "force-dynamic";

/**
 * NexBoard's Commercial section reads Lens's plans here (contract plans_v1, NexBoard plans 13zz14 and 13zz18):
 * { version, items, fees }. Lens Academic plans are changeable through POST plans/changes; Lens's own subscription
 * plans are listed read only (changeable: false, with the reason).
 */
export async function GET(request: Request) {
  return nexboardGet(request, "plans", async () => okJson("plans_v1", await plansCatalogue(), { platform: "lens" }));
}
