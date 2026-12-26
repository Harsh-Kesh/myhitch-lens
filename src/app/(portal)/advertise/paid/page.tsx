import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { confirmCheckoutReturn, confirmPortalReturn } from "@/lib/publicationOrders";

/**
 * Where the buyer returns after an ad is paid for (the Portal payment page, or Stripe Checkout with `session_id`):
 * confirmed with the Portal or Stripe, then the ad is booked.
 */
export default async function AdPaidPage({ searchParams }: { searchParams: Promise<{ order?: string; session_id?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const { order, session_id: sessionId } = await searchParams;
  if (!order || (sessionId !== undefined && !/^cs_[A-Za-z0-9_]+$/.test(sessionId))) redirect("/advertise");

  const confirm = sessionId ? confirmCheckoutReturn(order, sessionId, session.user.id) : confirmPortalReturn(order, session.user.id);
  const result = await confirm.catch((e) => {
    console.error("[ad payment] confirm failed", e instanceof Error ? e.message : e);
    return "pending" as const;
  });
  if (result === "paid") redirect("/advertise?paid=1");

  return (
    <div className={dashCard}>
      <h3 className={dashHeading}>{result === "pending" ? "We're confirming your payment" : "We couldn't find that payment"}</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        {result === "pending"
          ? "Your payment is still being confirmed. Your ad is booked as soon as it is: check Advertise again in a minute."
          : "Nothing was charged for this link. Pay for your ad from Advertise."}
      </p>
      <Link href="/advertise" className={buttonClasses("primary", "md")}>
        Go to Advertise
      </Link>
    </div>
  );
}
