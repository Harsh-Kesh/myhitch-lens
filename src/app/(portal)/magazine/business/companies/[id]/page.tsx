import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { ISSUE_STATE } from "@/app/(portal)/company/magazine/status";
import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { getIssueForStaff } from "@/lib/companyMagazine";
import { magazineFooter, pageName } from "@/lib/companyMagazineRules";
import { businessGateOn } from "@/lib/nexboardBusiness";

import { IssueDecision } from "./IssueDecision";

export const metadata = { title: "Company magazine | MYHitch Lens" };

/** Editor/admin: every page of one issue of a company's own magazine, and what can be done with it. */
export default async function CompanyIssueStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if (!["editor", "admin"].includes(session.user.role)) redirect("/explore");
  const issue = await getIssueForStaff((await params).id);
  if (!issue) notFound();
  const { row, pages, showing } = issue;
  return (
    <>
      <ViewHeader
        title={`${row.magazine}: ${row.label}`}
        subtitle={`${issue.title} · by ${row.orgName} · ${ISSUE_STATE[row.state].label}${showing === "published" ? " (the company is working on a new version; this is the one on the site)" : ""}`}
        actions={
          <Link href="/magazine/business/companies" className="text-[13px] font-semibold text-primary hover:underline">
            ← Company Magazines
          </Link>
        }
      />
      <IssueDecision id={row.id} canDecide={!businessGateOn() && showing === "sent"} approved={row.state === "approved" || row.state === "live"} online={row.online} note={issue.reviewNote} waiting={businessGateOn() && row.state === "submitted"} />
      <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-6">
        {pages.map((p, i) => (
          <figure key={i} className="[contain-intrinsic-size:300px_450px] [content-visibility:auto]">
            <div className="overflow-hidden rounded shadow ring-1 ring-black/10">
              <BusinessPageCanvas design={p} orgName={row.magazine} footer={magazineFooter(row.magazine, row.label, p, i)} />
            </div>
            <figcaption className="mt-1.5 text-[12px] text-text-muted">{pageName(i)}</figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}
