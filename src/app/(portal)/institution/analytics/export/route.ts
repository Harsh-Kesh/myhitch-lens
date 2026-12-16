import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { roleCan } from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";
import { resolveMembership } from "@/lib/institutions";
import { institutionArticles, toCsv } from "@/lib/institutionStats";

export const dynamic = "force-dynamic";

/** The institution's articles as CSV, for owners and admins on a plan with analytics export. */
export async function GET() {
  const PLAN_LIMITS = await planLimits();
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const m = await resolveMembership(session.user.id);
  if (!m || !roleCan(m.role, "view_analytics")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (!PLAN_LIMITS[m.institution.plan].analyticsExport) return NextResponse.json({ error: "Export isn't included in your plan." }, { status: 403 });
  const rows = await institutionArticles(m.institution.id, 10_000);
  const csv = toCsv(
    ["id", "title", "author", "department", "status", "published_at", "reads", "likes", "industry_contacts"],
    rows.map((r) => [r.id, r.title, r.author, r.department, r.status, r.publishedAt, r.reads, r.likes, r.contacts]),
  );
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${m.institution.slug}-articles-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
