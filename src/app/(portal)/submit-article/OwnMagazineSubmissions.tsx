import Link from "next/link";

import { ISSUE_STATE } from "@/app/(portal)/company/magazine/status";
import { LocalTime } from "@/components/ui/LocalTime";
import { cn } from "@/lib/cn";
import type { OwnIssueRow } from "@/lib/companyMagazine";

/** Issues of the company's own magazine that were sent to MYHitch, with where each one is. */
export function OwnMagazineSubmissions({ issues }: { issues: OwnIssueRow[] }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby="own-magazine-submissions">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="own-magazine-submissions" className="font-heading text-[17px] font-bold text-text-main">
            Your magazine
          </h2>
          <p className="text-[12.5px] text-text-muted">Issues your company sent to MYHitch from the Magazine Studio.</p>
        </div>
        <Link href="/company/magazine" className="text-[13px] font-semibold text-primary hover:underline">
          Open the Magazine Studio
        </Link>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-bg-secondary text-[13px]">
        {issues.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5">
            <div className="min-w-[200px] flex-1">
              <p className="font-semibold text-text-main">
                {i.label} issue · {i.pageCount} pages
              </p>
              <p className="text-[11px] text-text-muted">
                {i.title}
                {i.submittedAt && (
                  <>
                    {" · Sent "}
                    <LocalTime iso={i.submittedAt} dateOnly />
                  </>
                )}
              </p>
              {i.state === "changes_requested" && i.reviewNote && (
                <p className="mt-1 text-[11.5px] text-text-main">
                  <span className="font-semibold">MYHitch:</span> {i.reviewNote}
                </p>
              )}
            </div>
            <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", ISSUE_STATE[i.state].tone)}>{ISSUE_STATE[i.state].label}</span>
            <Link href={`/company/magazine/${i.month}`} className="font-semibold text-primary hover:underline">
              Open
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
