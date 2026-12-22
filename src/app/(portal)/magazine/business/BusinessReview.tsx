"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formControlSm } from "@/components/ui/Form";
import { ViewHeader } from "@/components/ui/ViewHeader";
import type { ReviewIssue, ReviewPage } from "@/lib/businessMagazine";
import { cn } from "@/lib/cn";

import { decideBusinessPage, releaseBusinessIssue } from "./actions";

const STATUS: Record<ReviewPage["status"], { label: string; tone: string }> = {
  draft: { label: "Draft (not sent)", tone: "bg-bg-tertiary text-text-muted" },
  submitted: { label: "Waiting for review", tone: "bg-amber-100 text-amber-800" },
  changes_requested: { label: "Changes requested", tone: "bg-red-100 text-red-700" },
  approved: { label: "Approved", tone: "bg-emerald-100 text-emerald-800" },
};
const ORDER: ReviewPage["status"][] = ["submitted", "approved", "changes_requested", "draft"];

export function BusinessReview({ issue, months, gate }: { issue: ReviewIssue; months: { month: string; label: string; released: boolean; waiting: number }[]; gate: boolean }) {
  const router = useRouter();
  const [title, setTitle] = useState(issue.title ?? `MYHitch Lens Business · ${issue.label}`);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const released = !!issue.releasedAt;
  const approved = issue.pages.filter((p) => p.status === "approved").length;
  const pages = [...issue.pages].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

  function release() {
    if (!confirmRelease) return setConfirmRelease(true);
    setError(null);
    startTransition(async () => {
      const res = await releaseBusinessIssue(issue.month, title);
      setConfirmRelease(false);
      if ("error" in res) setError(res.error);
      else router.refresh();
    });
  }

  return (
    <>
      <ViewHeader
        title="Business Magazine"
        subtitle={
          gate
            ? "Lens Business companies design up to 4 pages of their own for each monthly issue. MYHitch approves the pages in NexBoard; release the issue here."
            : "Lens Business companies design up to 4 pages of their own for each monthly issue. Approve the pages, then release the issue."
        }
        actions={
          <select className={cn(formControlSm, "w-auto")} value={issue.month} onChange={(e) => router.push(`/magazine/business?month=${e.target.value}`)}>
            {months.map((m) => (
              <option key={m.month} value={m.month}>
                {m.label}
                {m.released ? " (released)" : m.waiting ? ` (${m.waiting} waiting)` : ""}
              </option>
            ))}
          </select>
        }
      />

      <div className={cn(dashCard, "mb-6")}>
        <p className={dashHeading}>{issue.label} issue</p>
        {released ? (
          <p className="text-[13px] text-text-muted">
            Released on {new Date(issue.releasedAt!).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })} as “{issue.title}”, with {approved} page
            {approved === 1 ? "" : "s"}.{" "}
            <Link href={`/issues/business/${issue.month}`} className="font-semibold text-primary hover:underline">
              Read it
            </Link>
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-[260px] flex-1 flex-col gap-1">
              <span className="text-[11px] font-semibold text-text-muted uppercase">Cover title</span>
              <input className={formControlSm} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <Button disabled={isPending || approved === 0} onClick={release} className={confirmRelease ? "bg-amber-500" : undefined}>
              {confirmRelease ? `Release with ${approved} page${approved === 1 ? "" : "s"}? Click again` : "Release issue"}
            </Button>
            <p className="w-full text-[12px] text-text-muted">
              {approved} approved, {issue.pages.filter((p) => p.status === "submitted").length} waiting. Only approved pages go in; after release they can&apos;t change.
            </p>
          </div>
        )}
        {error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}
      </div>

      {!pages.length ? (
        <p className="rounded-xl border border-dashed border-line p-10 text-center text-[13px] text-text-muted">No company has designed a page for this issue yet.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-6">
          {pages.map((p) => (
            <PageCard key={p.id} page={p} released={released} gate={gate} />
          ))}
        </div>
      )}
    </>
  );
}

function PageCard({ page, released, gate }: { page: ReviewPage; released: boolean; gate: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [shown, setShown] = useState(0);
  const canDecide = !gate && !released && page.status !== "draft";
  const count = page.pages.length;
  const at = Math.min(shown, count - 1);

  function decide(decision: "approve" | "changes") {
    setError(null);
    startTransition(async () => {
      const res = await decideBusinessPage(page.id, decision, note);
      if ("error" in res) setError(res.error);
      else {
        setAsking(false);
        setNote("");
        router.refresh();
      }
    });
  }

  return (
    <div className={cn(dashCard, "flex flex-col gap-3 p-4 max-[480px]:p-4")}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate font-heading text-[15px] font-bold text-text-main">{page.orgName}</p>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold", STATUS[page.status].tone)}>{STATUS[page.status].label}</span>
      </div>
      {count > 1 && (
        <div className="flex items-center gap-1" role="tablist" aria-label={`${page.orgName}'s pages`}>
          <span className="mr-1 text-[11px] font-bold tracking-wider text-text-muted uppercase">{count} pages</span>
          {page.pages.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === at}
              onClick={() => setShown(i)}
              className={cn(
                "min-w-8 cursor-pointer rounded-md border px-2 py-0.5 text-[12px] font-semibold",
                i === at ? "border-primary bg-primary text-text-inverse" : "border-line bg-bg-primary text-text-main hover:border-primary",
              )}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-hidden rounded ring-1 ring-black/10">
        <BusinessPageCanvas key={at} design={page.pages[at]} orgName={page.orgName} />
      </div>
      {!page.onBusiness && !released && (
        <p className="rounded-md border border-danger/40 bg-danger/8 px-3 py-2 text-[12px] font-medium text-danger">
          This company&apos;s Lens Business plan has ended. Its pages can&apos;t be approved, and they stay out of the issue.
        </p>
      )}
      {page.reviewNote && <p className="text-[12px] text-text-muted">Note sent: {page.reviewNote}</p>}
      <p className="text-[11.5px] text-text-muted">
        {page.submittedAt ? `Sent ${new Date(page.submittedAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}` : `Last saved ${new Date(page.updatedAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}`}
      </p>
      {gate && !released && page.status === "submitted" && <p className="text-[12px] text-text-muted">Waiting for MYHitch&apos;s decision in NexBoard, usually within a minute.</p>}
      {canDecide && (
        <div className="flex flex-col gap-2">
          {asking ? (
            <>
              <textarea className={formControlSm} rows={3} maxLength={1000} placeholder="What should the company change?" value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" disabled={isPending || !note.trim()} onClick={() => decide("changes")}>
                  Send back
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <div className="flex gap-2">
              {page.status !== "approved" && page.onBusiness && (
                <Button size="sm" disabled={isPending} onClick={() => decide("approve")}>
                  Approve
                </Button>
              )}
              <Button size="sm" variant="secondary" disabled={isPending} onClick={() => setAsking(true)}>
                Request changes
              </Button>
            </div>
          )}
        </div>
      )}
      {error && <p className="text-[12px] text-danger">{error}</p>}
    </div>
  );
}
