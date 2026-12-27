import type { AdBookingStatus } from "@/generated/prisma/client";
import { publishingGateOn } from "@/lib/editorialDecisions";
import { badRequest, nexboardGet, okJson } from "@/lib/nexboardApi";
import { AD_STATUSES, adBookingsForNexboard } from "@/lib/nexboardPublishing";

export const dynamic = "force-dynamic";

/**
 * Advertisement bookings for MYHitch NexBoard (contract lens_ad_bookings_v1, NexBoard plan 13zz74), oldest first.
 * ?status= narrows the list; without it, the newest 200 of every status. meta.issues lists the issues open for booking
 * and the space each has left per format.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "ads", async (params) => {
    const raw = params.get("status");
    if (raw && !(AD_STATUSES as readonly string[]).includes(raw)) return badRequest(`status must be one of ${AD_STATUSES.join(", ")}.`);
    const { items, total, issues } = await adBookingsForNexboard(raw as AdBookingStatus | null);
    return okJson("lens_ad_bookings_v1", items, { platform: "lens", meta: { count: items.length, total, status: raw ?? "all", gate: publishingGateOn() ? "on" : "off", issues } });
  });
}
