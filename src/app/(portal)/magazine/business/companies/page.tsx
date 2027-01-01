import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { ISSUE_STATE } from "@/app/(portal)/company/magazine/status";
import { EmptyState } from "@/components/ui/DashboardKit";
import { LocalTime } from "@/components/ui/LocalTime";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import { listIssuesForStaff } from "@/lib/companyMagazine";
import { businessGateOn } from "@/lib/nexboardBusiness";

export const metadata = { title: "Company magazines | MYHitch Lens" };

/** Editor/admin: the issues of companies' own magazines, those waiting for MYHitch first. */
export default async function CompanyMagazinesStaffPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if (!["editor", "admin"].includes(session.user.role)) redirect("/explore");
  const rows = await listIssuesForStaff();
  return (
    <>
      <ViewHeader
        title="Company Magazines"
        subtitle={
          businessGateOn()
            ? "Magazines that Lens Business companies make themselves. MYHitch approves each issue in NexBoard, then the company publishes it. You can take a published issue down here."
            : "Magazines that Lens Business companies make themselves. Approve each issue or send it back; the company publishes it."
        }
        actions={
          <Link href="/magazine/business" className="text-[13px] font-semibold text-primary hover:underline">
            ← Business Magazine
          </Link>
        }
      />
      {!rows.length ? (
        <EmptyState text="No company has sent an issue of its own magazine yet." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-bg-secondary">
          <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] font-semibold tracking-wide text-text-muted uppercase">
                <th className="px-5 py-3">Magazine</th>
                <th className="px-5 py-3">Issue</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Sent</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-b-0">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-text-main">{r.magazine}</p>
                    <p className="text-[11px] text-text-muted">{r.orgName}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    {r.label} · {r.pageCount} pages
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", ISSUE_STATE[r.state].tone)}>{ISSUE_STATE[r.state].label}</span>
                    {r.online && r.state !== "live" && <p className="mt-1 text-[11px] text-text-muted">An earlier version is on the site</p>}
                  </td>
                  <td className="px-5 py-3.5 text-text-muted">{r.submittedAt ? <LocalTime iso={r.submittedAt} dateOnly /> : "—"}</td>
                  <td className="px-5 py-3.5">
                    <Link href={`/magazine/business/companies/${r.id}`} className="font-semibold text-primary hover:underline">
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
