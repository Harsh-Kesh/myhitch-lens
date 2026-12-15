"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import type { CommentReportRow } from "@/lib/comments";
import { keepReportedComment, removeReportedComment } from "./commentActions";

/** Reported comments, the longest waiting first: remove the comment, or keep it and close its reports. */
export function CommentReportsQueue({ rows }: { rows: CommentReportRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ error: string } | { ok: true }>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if ("error" in res) setError(res.error);
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return <p className="rounded-lg border border-line bg-bg-secondary p-6 text-center text-[13px] text-text-muted">No reported comments are waiting.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-[12.5px] text-danger">{error}</p>}
      {rows.map((r) => (
        <div key={r.commentId} className="rounded-lg border border-line bg-bg-secondary p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-text-muted">
            <span>
              <strong className="text-text-main">{r.authorName}</strong> on{" "}
              <Link href={`/article?id=${r.articleId}#discussion`} className="text-primary underline" target="_blank">
                {r.articleTitle}
              </Link>
            </span>
            <span>
              {r.reports} report{r.reports === 1 ? "" : "s"} · first {r.firstReportedAt.slice(0, 10)}
            </span>
          </div>
          <p className="mb-3 rounded-md border border-line bg-bg-primary p-3 text-[13px] whitespace-pre-line text-text-main">{r.text}</p>
          <ul className="mb-3 list-disc pl-5 text-[12px] text-text-muted">
            {r.reasons.map((reason, i) => (
              <li key={i}>{reason}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" className="bg-danger hover:bg-danger" disabled={pending} onClick={() => window.confirm("Remove this comment for everyone?") && run(() => removeReportedComment(r.commentId))}>
              Remove comment
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => keepReportedComment(r.commentId))}>
              Keep it
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
