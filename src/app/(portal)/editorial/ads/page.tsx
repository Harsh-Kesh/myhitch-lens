import { ViewHeader } from "@/components/ui/ViewHeader";
import { listAdBookingsForReview } from "@/lib/adBookings";
import { publishingGateOn } from "@/lib/editorialDecisions";

import { AdReviewQueue } from "./AdReviewQueue";

/** MYHitch staff review advertising bookings: approve (holds the space), ask for changes, or reject. */
export default async function AdReviewPage() {
  const { waiting, recent } = await listAdBookingsForReview();
  return (
    <>
      <ViewHeader title="Ad bookings" subtitle="Review advertisements before their space is held. Approved ads are held for 7 days while the advertiser pays." />
      <AdReviewQueue waiting={waiting} recent={recent} gate={publishingGateOn()} />
    </>
  );
}
