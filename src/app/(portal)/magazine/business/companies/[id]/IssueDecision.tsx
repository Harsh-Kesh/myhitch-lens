"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { dashCard } from "@/components/ui/DashboardKit";
import { formControlSm } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

import { decideCompanyIssue, takeDownCompanyIssue } from "../actions";

export function IssueDecision({ id, canDecide, approved, online, note, waiting }: { id: string; canDecide: boolean; approved: boolean; online: boolean; note: string | null; waiting: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState<"changes" | "takedown" | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(action: () => Promise<{ error: string } | { ok: true }>) {
    setError(null);
    start(async () => {
      const res = await action();
      if ("error" in res) return setError(res.error);
      setAsking(null);
      setText("");
      router.refresh();
    });
  }

  return (
    <div className={cn(dashCard, "flex flex-col gap-3 p-4 max-[480px]:p-4")}>
      {waiting && <p className="text-[13px] text-text-muted">Waiting for MYHitch&apos;s decision in NexBoard, usually within a minute.</p>}
      {note && <p className="text-[13px] text-text-muted">Note sent: {note}</p>}
      {asking ? (
        <>
          <textarea
            className={formControlSm}
            rows={3}
            maxLength={1000}
            value={text}
            placeholder={asking === "changes" ? "What should the company change?" : "Why is this issue taken off the site? The company sees this."}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={pending || !text.trim()} onClick={() => run(() => (asking === "changes" ? decideCompanyIssue(id, "changes", text) : takeDownCompanyIssue(id, text)))}>
              {asking === "changes" ? "Send back" : "Take it off the site"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canDecide && !approved && (
            <Button size="sm" disabled={pending} onClick={() => run(() => decideCompanyIssue(id, "approve", ""))}>
              Approve
            </Button>
          )}
          {canDecide && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsking("changes")}>
              Request changes
            </Button>
          )}
          {online && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsking("takedown")}>
              Take off the site
            </Button>
          )}
          {!canDecide && !online && !waiting && !note && <p className="text-[13px] text-text-muted">Nothing to do here now.</p>}
        </div>
      )}
      {error && <p className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}
