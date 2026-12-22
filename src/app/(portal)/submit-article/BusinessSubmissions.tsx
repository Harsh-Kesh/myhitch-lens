import Link from "next/link";

import { LocalTime } from "@/components/ui/LocalTime";
import type { SentMagazinePage } from "@/lib/businessMagazine";
import { cn } from "@/lib/cn";

/**
 * The company's Lens Business magazine pages that were sent to MYHitch ("Send to MYHitch" in the Magazine Page
 * Studio), listed in the Submit section beside the person's articles, with where each one is.
 */

const STATUS: Record<string, { label: string; className: string; note: string }> = {
  submitted: { label: "In review", className: "bg-warning/10 text-warning", note: "MYHitch is reviewing your pages." },
  changes_requested: { label: "Changes requested", className: "bg-danger/10 text-danger", note: "MYHitch sent your pages back." },
  approved: { label: "Approved", className: "bg-success/10 text-success", note: "Your pages will be in the issue when it is released." },
  released: { label: "In the magazine", className: "bg-primary/10 text-primary", note: "Your pages are in the released issue." },
  draft: { label: "Not sent", className: "bg-bg-tertiary text-text-muted", note: "Changed after you sent it: send it again when it's ready." },
};

export function BusinessSubmissions({ pages }: { pages: SentMagazinePage[] }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby="business-submissions">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="business-submissions" className="font-heading text-[17px] font-bold text-text-main">
            Business magazine pages
          </h2>
          <p className="text-[12.5px] text-text-muted">Pages your company sent to MYHitch from the Magazine Page Studio.</p>
        </div>
        <Link href="/company/magazine-page" className="text-[13px] font-semibold text-primary hover:underline">
          Open the studio
        </Link>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line bg-bg-secondary">
        <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold tracking-wide text-text-muted uppercase">
              <th className="px-5 py-3">Magazine issue</th>
              <th className="px-5 py-3">Approval status</th>
              <th className="px-5 py-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const status = STATUS[p.released && p.status === "approved" ? "released" : p.status] ?? STATUS.submitted;
              return (
                <tr key={p.id} className="border-b border-line last:border-b-0">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-text-main">
                      {p.label} Business magazine · {p.pageCount} page{p.pageCount === 1 ? "" : "s"}
                    </p>
                    <p className="text-[11px] text-text-muted">
                      {p.orgName}
                      {p.sentAt && (
                        <>
                          {" · Sent "}
                          <LocalTime iso={p.sentAt} dateOnly />
                        </>
                      )}
                    </p>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", status.className)}>{status.label}</span>
                    <p className="mt-1.5 max-w-[320px] text-[11px] text-text-muted">{status.note}</p>
                    {p.status === "changes_requested" && p.reviewNote && (
                      <p className="mt-1 max-w-[320px] text-[11.5px] text-text-main">
                        <span className="font-semibold">MYHitch:</span> {p.reviewNote}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    {p.released ? (
                      <Link href={`/issues/business/${p.month}`} className="text-[13px] font-semibold text-primary hover:underline">
                        Read the issue
                      </Link>
                    ) : p.editable ? (
                      <Link href="/company/magazine-page" className="text-[13px] font-semibold text-primary hover:underline">
                        {p.status === "changes_requested" || p.status === "draft" ? "Edit and send again" : "Open"}
                      </Link>
                    ) : (
                      <span className="text-[12px] text-text-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
