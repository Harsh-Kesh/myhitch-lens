import Link from "next/link";

import { EmptyState } from "@/components/ui/DashboardKit";
import { LocalTime } from "@/components/ui/LocalTime";
import { ROLE_NAMES, STATUS_NAMES } from "@/lib/research/access";
import type { PaperListItem } from "@/lib/research/papers";
import { templateById } from "@/lib/research/templates";

import { scoreTone, STATUS_TONE } from "./tones";
import { Pill } from "./ui";

/** A table of papers for the Studio's lists (own, shared, supervising, the institution's cohort). */
export function PaperList({ papers, empty, showOwner = false, showRole = false, extra }: { papers: (PaperListItem & { supervisors?: string[] })[]; empty: string; showOwner?: boolean; showRole?: boolean; extra?: (p: PaperListItem) => React.ReactNode }) {
  if (!papers.length) return <EmptyState text={empty} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-line/60 text-[11.5px] font-semibold text-text-muted uppercase">
            <th className="py-2 pr-3">Paper</th>
            {showOwner && <th className="py-2 pr-3">Author</th>}
            <th className="py-2 pr-3">Status</th>
            <th className="py-2 pr-3">Readiness</th>
            <th className="py-2 pr-3">Words</th>
            <th className="py-2 pr-3">Due</th>
            <th className="py-2 pr-3">Updated</th>
            {extra && <th className="py-2" />}
          </tr>
        </thead>
        <tbody>
          {papers.map((p) => (
            <tr key={p.id} className="border-b border-line/40 align-top last:border-0">
              <td className="py-2.5 pr-3">
                {p.role === "institution" && p.status === "draft" ? (
                  // Drafts stay private to the student and their supervisors (roleOn), so the cohort list doesn't link them.
                  <span className="font-semibold text-text-main" title="Drafts are private to the student and their supervisors">
                    {p.title}
                  </span>
                ) : (
                  <Link href={`/research/${p.id}`} className="font-semibold text-text-main hover:text-primary">
                    {p.title}
                  </Link>
                )}
                <span className="block text-[11.5px] text-text-muted">
                  {templateById(p.paperType).name}
                  {showRole ? ` · you: ${ROLE_NAMES[p.role]}` : ""}
                  {p.supervisors?.length ? ` · supervised by ${p.supervisors.join(", ")}` : ""}
                </span>
              </td>
              {showOwner && <td className="py-2.5 pr-3 text-text-main">{p.ownerName}</td>}
              <td className="py-2.5 pr-3">
                <Pill tone={STATUS_TONE[p.status] ?? "muted"}>{STATUS_NAMES[p.status] ?? p.status}</Pill>
                {p.openComments > 0 && <span className="mt-1 block text-[11.5px] text-warning">{p.openComments} open comment{p.openComments === 1 ? "" : "s"}</span>}
              </td>
              <td className="py-2.5 pr-3">{p.score === null ? <span className="text-text-muted">–</span> : <Pill tone={scoreTone(p.score)}>{p.score}</Pill>}</td>
              <td className="py-2.5 pr-3 text-text-muted">{p.words.toLocaleString("en-AU")}</td>
              <td className="py-2.5 pr-3 text-text-muted">{p.dueAt ? <LocalTime iso={p.dueAt} dateOnly /> : "–"}</td>
              <td className="py-2.5 pr-3 text-text-muted">
                <LocalTime iso={p.updatedAt} dateOnly />
              </td>
              {extra && <td className="py-2.5">{extra(p)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
