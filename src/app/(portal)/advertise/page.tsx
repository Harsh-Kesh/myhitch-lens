import { auth } from "@/auth";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { AD_HOLD_DAYS, bookableIssues } from "@/lib/adCatalog";
import { listMyAdBookings, spaceByFormat } from "@/lib/adBookings";
import { getPlanCode } from "@/lib/entitlements";
import { adProducts } from "@/lib/lensPrices";
import { settleOpenPortalOrders } from "@/lib/publicationOrders";

import { AdvertiseView } from "./AdvertiseView";

/** Book a one-time advertisement in the magazine or on the homepage (spec v1.0 section 3): reviewed, held, then paid. */
export default async function AdvertisePage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const session = await auth();
  const userId = session!.user.id;
  const issues = bookableIssues(new Date());
  const readSpaces = () => Promise.all(issues.map(async (i) => [i.id, await spaceByFormat(i.id)] as const));
  // A payment taken through the Portal whose buyer never came back to Lens is caught up (and booked) here. That asks the
  // Portal, so the page reads its lists meanwhile and reads them again only when something was booked.
  const [caughtUp, products, plan, ...first] = await Promise.all([
    settleOpenPortalOrders(userId),
    adProducts(),
    getPlanCode(userId),
    listMyAdBookings(userId),
    readSpaces(),
  ]);
  const [bookings, spaces] = caughtUp ? await Promise.all([listMyAdBookings(userId), readSpaces()]) : first;
  const { paid } = await searchParams;

  return (
    <>
      <ViewHeader
        title="Advertise"
        subtitle={`One-time placements in the monthly MYHitch Lens issue or on the homepage. MYHitch reviews each ad first; once approved, its space is held for ${AD_HOLD_DAYS} days while you pay.`}
      />
      {paid === "1" && <p className="mb-4 rounded-lg bg-success/10 p-3 text-[13px] text-success">Payment received: your ad is booked.</p>}
      <AdvertiseView
        products={products}
        issues={issues}
        spaces={Object.fromEntries(spaces)}
        isBusiness={plan === "business"}
        bookings={bookings}
      />
    </>
  );
}
