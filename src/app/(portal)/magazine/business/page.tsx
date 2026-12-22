import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getReviewIssue, isMonth, openIssueMonth, reviewMonths } from "@/lib/businessMagazine";
import { businessGateOn } from "@/lib/nexboardBusiness";

import { BusinessReview } from "./BusinessReview";

export const metadata = { title: "Business magazine | MYHitch Lens" };

/** Editor/admin: review the pages Lens Business companies designed for an issue, then release it. */
export default async function BusinessMagazineReviewPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if (!["editor", "admin"].includes(session.user.role)) redirect("/explore");

  const { month: asked } = await searchParams;
  const month = isMonth(asked) ? asked : await openIssueMonth();
  const [issue, months] = await Promise.all([getReviewIssue(month), reviewMonths()]);
  return <BusinessReview issue={issue} months={months} gate={businessGateOn()} />;
}
