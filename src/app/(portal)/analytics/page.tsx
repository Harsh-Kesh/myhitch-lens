import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { LockedFeature } from "@/components/ui/LockedFeature";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { getAnalyticsData, getAudienceInsights, getPlatformAnalytics, getTeamAnalytics } from "@/lib/dashboard";
import { getEntitlements } from "@/lib/entitlements";
import { prisma } from "@/lib/prisma";
import { AuthorAnalyticsView } from "./AuthorAnalyticsView";
import { PlatformAnalyticsView } from "./PlatformAnalyticsView";

/** Authors see their own portfolio; editors/admins see a platform-wide rollup instead. */
export default async function AnalyticsPage() {
  const session = await auth();
  const isEditor = ["editor", "admin"].includes(session!.user.role);

  if (isEditor) {
    const data = await getPlatformAnalytics();
    return <PlatformAnalyticsView data={data} />;
  }

  // A company member sees the whole team's analytics, and only with Lens Business.
  if (session!.user.role === "corporate") {
    // Team members see it only when the company's owner gave them the analytics page.
    const membership = await prisma.orgMembership.findFirst({ where: { userId: session!.user.id }, select: { isAdmin: true, canAnalytics: true } });
    if (!membership || !(membership.isAdmin || membership.canAnalytics)) redirect("/company");
    const team = await getTeamAnalytics(session!.user.id);
    if (!team) {
      return (
        <>
          <ViewHeader title="Analytics Hub" subtitle="Performance of your whole team's published articles." />
          <LockedFeature title="Team analytics" plan="Lens Business" description="Advanced analytics across every author in your company." />
        </>
      );
    }
    return (
      <AuthorAnalyticsView
        data={team.data}
        level={team.level}
        insights={team.insights}
        title="Team Analytics"
        subtitle="Engagement, reads and revenue across every author in your company."
      />
    );
  }

  const [data, entitlements] = await Promise.all([
    getAnalyticsData(session!.user.id),
    getEntitlements(session!.user.id),
  ]);
  const insights = entitlements.audienceInsights ? await getAudienceInsights(session!.user.id) : null;
  return <AuthorAnalyticsView data={data} level={entitlements.analytics} insights={insights} />;
}
