import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState, StatChip } from "@/components/ui/DashboardKit";
import { BarChartIcon, BookIcon, BriefcaseIcon, HeartIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { consortiumReport } from "@/lib/consortiums";
import { planLimits } from "@/lib/academicPlans";
import { listDepartments } from "@/lib/institutions";
import { institutionArticles, institutionOverview } from "@/lib/institutionStats";

import { requirePage } from "../context";

const STATUS: Record<string, string> = {
  draft: "Draft",
  institution_review: "Institution review",
  in_review: "Lens review",
  changes_requested: "Changes requested",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
  rejected: "Not accepted",
  archived: "Archived",
  pending_exchange: "Exchange Hub",
};

export default async function InstitutionAnalyticsPage() {
  const PLAN_LIMITS = await planLimits();
  const m = await requirePage("view_analytics");
  const [overview, articles, departments, consortium] = await Promise.all([
    institutionOverview(m.institution.id),
    institutionArticles(m.institution.id, 500),
    listDepartments(m.institution.id),
    m.institution.consortiumId ? consortiumReport(m.institution.consortiumId) : Promise.resolve(null),
  ]);
  const canExport = PLAN_LIMITS[m.institution.plan].analyticsExport;
  const c = overview.checks30d;
  return (
    <>
      <div className="mb-6 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[520px]:grid-cols-1">
        <StatChip icon={<BookIcon className="size-4" />} value={overview.articles.published} label="Published" accent />
        <StatChip icon={<BarChartIcon className="size-4" />} value={overview.reads} label="Reads" />
        <StatChip icon={<HeartIcon className="size-4" />} value={overview.likes} label="Likes" />
        <StatChip icon={<BriefcaseIcon className="size-4" />} value={overview.industryContacts} label="Industry contacts" />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-6 max-[1000px]:grid-cols-1">
        <section className={dashCard}>
          <h3 className={dashHeading}>Automatic checks, last 30 days</h3>
          <p className="text-[13px] text-text-muted">
            Passed <strong className="text-text-main">{c.passed}</strong> · didn&apos;t pass <strong className="text-text-main">{c.failed}</strong> · could
            not run <strong className="text-text-main">{c.errors}</strong>
          </p>
        </section>
        <section className={dashCard}>
          <h3 className={dashHeading}>Export</h3>
          {canExport ? (
            <Link href="/institution/analytics/export" className={buttonClasses("primary", "sm")} prefetch={false}>
              Download articles (CSV)
            </Link>
          ) : (
            <p className="text-[13px] text-text-muted">Analytics export comes with the Institution and Consortium plans.</p>
          )}
          <h3 className={cn(dashHeading, "mt-5")}>Repository export</h3>
          <p className="mb-3 text-[13px] text-text-muted">
            Every published article, academic-only ones included, in Dublin Core for your university repository. Public articles can also be
            harvested over OAI-PMH at <code className="rounded bg-canvas px-1 py-0.5 text-[12px]">/api/oai</code> (set: your institution&apos;s slug).
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/institution/analytics/repository?format=xml" className={buttonClasses("secondary", "sm")} prefetch={false}>
              Dublin Core XML
            </Link>
            <Link href="/institution/analytics/repository?format=json" className={buttonClasses("secondary", "sm")} prefetch={false}>
              JSON
            </Link>
          </div>
        </section>
      </div>

      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>By department</h3>
        {departments.length === 0 ? (
          <EmptyState text="No departments yet." />
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="text-[11px] text-text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Department</th>
                <th className="py-2 pr-3">Members</th>
                <th className="py-2 pr-3">Editors</th>
                <th className="py-2">Articles</th>
              </tr>
            </thead>
            <tbody>
              {departments.map((d) => (
                <tr key={d.id} className="border-t border-line">
                  <td className="py-2 pr-3 text-text-main">{d.name}</td>
                  <td className="py-2 pr-3 text-text-muted">{d.members}</td>
                  <td className="py-2 pr-3 text-text-muted">{d.editors}</td>
                  <td className="py-2 text-text-muted">{d.articles}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={dashCard}>
        <h3 className={dashHeading}>Articles ({articles.length})</h3>
        {articles.length === 0 ? (
          <EmptyState text="No articles yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Article</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Reads</th>
                  <th className="py-2 pr-3">Likes</th>
                  <th className="py-2">Contacts</th>
                </tr>
              </thead>
              <tbody>
                {articles.map((a) => (
                  <tr key={a.id} className="border-t border-line">
                    <td className="py-2 pr-3">
                      <Link href={`/article?id=${a.id}`} className="font-semibold text-text-main hover:text-primary">
                        {a.title || "Untitled"}
                      </Link>
                      <span className="block text-[12px] text-text-muted">
                        {a.author}
                        {a.department ? ` · ${a.department}` : ""}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-text-muted">{STATUS[a.status] ?? a.status}</td>
                    <td className="py-2 pr-3 text-text-muted">{a.reads}</td>
                    <td className="py-2 pr-3 text-text-muted">{a.likes}</td>
                    <td className="py-2 text-text-muted">{a.contacts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {consortium && (
        <section className={cn(dashCard, "mt-6")}>
          <h3 className={dashHeading}>{consortium.name}: shared report</h3>
          <p className="mb-3 text-[13px] text-text-muted">
            Your institution is part of this consortium. Counts for every member institution, shared across the consortium.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Institution</th>
                  <th className="py-2 pr-3">Members</th>
                  <th className="py-2 pr-3">Published</th>
                  <th className="py-2 pr-3">In review</th>
                  <th className="py-2 pr-3">Reads</th>
                  <th className="py-2 pr-3">Likes</th>
                  <th className="py-2">Contacts</th>
                </tr>
              </thead>
              <tbody>
                {consortium.institutions.map((i) => (
                  <tr key={i.id} className={cn("border-t border-line", i.id === m.institution.id && "font-semibold")}>
                    <td className="py-2 pr-3 text-text-main">{i.name}</td>
                    <td className="py-2 pr-3 text-text-muted">{i.members}</td>
                    <td className="py-2 pr-3 text-text-muted">{i.published}</td>
                    <td className="py-2 pr-3 text-text-muted">{i.inReview}</td>
                    <td className="py-2 pr-3 text-text-muted">{i.reads}</td>
                    <td className="py-2 pr-3 text-text-muted">{i.likes}</td>
                    <td className="py-2 text-text-muted">{i.industryContacts}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-line font-semibold">
                  <td className="py-2 pr-3 text-text-main">All {consortium.totals.institutions}</td>
                  <td className="py-2 pr-3">{consortium.totals.members}</td>
                  <td className="py-2 pr-3">{consortium.totals.published}</td>
                  <td className="py-2 pr-3">{consortium.totals.inReview}</td>
                  <td className="py-2 pr-3">{consortium.totals.reads}</td>
                  <td className="py-2 pr-3">{consortium.totals.likes}</td>
                  <td className="py-2">{consortium.totals.industryContacts}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
