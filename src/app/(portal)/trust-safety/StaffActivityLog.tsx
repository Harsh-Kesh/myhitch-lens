import Link from "next/link";

import type { StaffAuditRow } from "@/lib/staffAudit";

const ACTION_LABEL: Record<string, string> = {
  "article.publish": "Published",
  "article.schedule": "Scheduled",
  "article.approve_awaiting_payment": "Approved (awaiting payment)",
  "ad.approve": "Approved ad",
  "ad.request_changes": "Asked for ad changes",
  "ad.reject": "Rejected ad",
  "article.request_changes": "Asked for changes",
  "article.reject": "Rejected",
  "report.takedown": "Took down (copyright)",
  "report.dismiss": "Dismissed copyright report",
  "appeal.reinstate": "Reinstated on appeal",
  "appeal.deny": "Denied appeal",
  "editorial_appeal.resolve": "Resolved editorial appeal",
  "editorial_appeal.deny": "Denied editorial appeal",
  "user.suspend": "Suspended",
  "user.unsuspend": "Lifted suspension",
  "comment.remove": "Removed comment",
  "comment_report.dismiss": "Kept reported comment",
  "nexboard.article_review": "NexBoard article review",
  "nexboard.academic_decision": "NexBoard Lens Academic decision",
  "nexboard.institution_update": "NexBoard institution change",
  "nexboard.invoice_create": "NexBoard invoice",
  "nexboard.exchange_review": "NexBoard Exchange review",
  "nexboard.legal_decision": "MYHitch Legal decision (NexBoard)",
};

const when = (iso: string) => new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC";

/** The staff audit log, newest first, 50 at a time ("Older" pages back through ?before=). */
export function StaffActivityLog({ rows, nextBefore, isFirstPage }: { rows: StaffAuditRow[]; nextBefore: string | null; isFirstPage: boolean }) {
  if (rows.length === 0) {
    return <p className="rounded-lg border border-line bg-bg-secondary p-6 text-center text-[13px] text-text-muted">No staff actions recorded yet.</p>;
  }
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-line bg-bg-secondary">
        <table className="w-full min-w-[640px] text-left text-[12.5px]">
          <thead className="border-b border-line text-[11px] tracking-wide text-text-muted uppercase">
            <tr>
              <th className="px-3 py-2 font-semibold">When</th>
              <th className="px-3 py-2 font-semibold">Who</th>
              <th className="px-3 py-2 font-semibold">Action</th>
              <th className="px-3 py-2 font-semibold">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line/60 align-top last:border-0">
                <td className="px-3 py-2 whitespace-nowrap text-text-muted">{when(r.createdAt)}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="font-semibold text-text-main">{r.actorName}</span>
                  <span className="ml-1 text-[11px] text-text-muted">({r.actorRole})</span>
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-text-main">{ACTION_LABEL[r.action] ?? r.action}</td>
                <td className="px-3 py-2 text-text-muted">
                  {r.targetType === "article" ? (
                    <Link href={`/article?id=${r.targetId}`} className="text-primary underline" target="_blank">
                      {r.summary ?? r.targetId}
                    </Link>
                  ) : (
                    (r.summary ?? `${r.targetType} ${r.targetId}`)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex justify-between text-[12.5px] font-semibold">
        {isFirstPage ? <span /> : <Link href="/trust-safety?tab=activity" className="text-primary">← Newest</Link>}
        {nextBefore && (
          <Link href={`/trust-safety?tab=activity&before=${encodeURIComponent(nextBefore)}`} className="text-primary">
            Older →
          </Link>
        )}
      </div>
    </div>
  );
}
