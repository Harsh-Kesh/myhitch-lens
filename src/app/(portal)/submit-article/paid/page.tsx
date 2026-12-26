import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { confirmCheckoutReturn, confirmPortalReturn } from "@/lib/publicationOrders";

/**
 * Where the buyer returns after an article is paid for: from the Portal payment page (`order` only) or from Stripe
 * Checkout (`order` and `session_id`). The payment is read back from the Portal or Stripe (never trusted from the URL)
 * and the article is published.
 */
export default async function ArticlePaidPage({ searchParams }: { searchParams: Promise<{ order?: string; session_id?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const { order, session_id: sessionId } = await searchParams;
  if (!order || (sessionId !== undefined && !/^cs_[A-Za-z0-9_]+$/.test(sessionId))) redirect("/submit-article");

  const confirm = sessionId ? confirmCheckoutReturn(order, sessionId, session.user.id) : confirmPortalReturn(order, session.user.id);
  const result = await confirm.catch((e) => {
    console.error("[article payment] confirm failed", e instanceof Error ? e.message : e);
    return "pending" as const;
  });
  if (result === "paid") redirect("/submit-article?paid=1");

  return (
    <div className={dashCard}>
      <h3 className={dashHeading}>{result === "pending" ? "We're confirming your payment" : "We couldn't find that payment"}</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        {result === "pending"
          ? "Your payment is still being confirmed. Your article is published as soon as it is: check Submit Article again in a minute."
          : "Nothing was charged for this link. Pay for your article from Submit Article."}
      </p>
      <Link href="/submit-article" className={buttonClasses("primary", "md")}>
        Go to Submit Article
      </Link>
    </div>
  );
}
