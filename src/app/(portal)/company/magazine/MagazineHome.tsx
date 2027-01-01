"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { Button, buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formControlSm } from "@/components/ui/Form";
import { LocalTime } from "@/components/ui/LocalTime";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import type { OwnIssueRow, OwnMagazineState } from "@/lib/companyMagazine";

import { deleteMagazineIssue, nameMagazine, publishMagazineIssue, startMagazineIssue } from "./actions";
import { ISSUE_STATE } from "./status";

const STEPS = [
  ["Design", "Make the cover and your pages here, or upload a design you already have (PDF or pictures)."],
  ["Save", "Save whenever you like and come back to it later."],
  ["Send to MYHitch", "MYHitch checks the issue, the same way as your pages in the Business magazine."],
  ["Publish", "Once it's approved, you publish it. Change it later and the new version is checked again first."],
];

export function MagazineHome({ state, subtitle }: { state: OwnMagazineState; subtitle: string }) {
  const router = useRouter();
  const { access, magazine, issues, startable } = state;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(magazine?.name ?? access.orgName);
  const [month, setMonth] = useState(startable[0]?.month ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = startable.some((s) => s.month === month) ? month : (startable[0]?.month ?? "");

  // MYHitch answers while the page is open.
  const waiting = issues.some((i) => i.state === "submitted");
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => router.refresh(), 20_000);
    return () => window.clearInterval(t);
  }, [waiting, router]);

  function run<T extends object>(action: () => Promise<{ error: string } | ({ ok: true } & T)>, then?: (r: { ok: true } & T) => void) {
    setError(null);
    start(async () => {
      const res = await action();
      if ("error" in res) return setError(res.error);
      then?.(res);
      router.refresh();
    });
  }

  const nameForm = (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => nameMagazine(name), () => setRenaming(false));
      }}
    >
      <label className="flex min-w-[240px] flex-1 flex-col gap-1">
        <span className="text-[11px] font-semibold text-text-muted uppercase">Magazine name</span>
        <input className={formControlSm} value={name} maxLength={120} required minLength={2} onChange={(e) => setName(e.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={pending}>
        {magazine ? "Save name" : "Start my magazine"}
      </Button>
      {magazine && (
        <Button size="sm" variant="secondary" onClick={() => setRenaming(false)}>
          Cancel
        </Button>
      )}
    </form>
  );

  return (
    <>
      <ViewHeader
        title={magazine?.name ?? "My Magazine"}
        subtitle={subtitle}
        actions={
          magazine && access.canEdit && !renaming ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setName(magazine.name);
                setRenaming(true);
              }}
            >
              Rename
            </Button>
          ) : undefined
        }
      />
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-[13px] text-red-800">{error}</p>}
      {!access.onBusiness && (
        <p className="mb-4 rounded-lg border border-line bg-bg-secondary px-4 py-3 text-[13px] text-text-muted">Your Lens Business plan has ended. Published issues stay online; new ones and changes need the plan.</p>
      )}

      {(!magazine || renaming) && access.canEdit && (
        <div className={cn(dashCard, "mb-6")}>
          <p className={dashHeading}>{magazine ? "Rename your magazine" : "Name your magazine"}</p>
          {nameForm}
          {magazine && <p className="mt-2 text-[12px] text-text-muted">Readers see the new name with the next issue MYHitch approves. Issues already out keep the name they have.</p>}
        </div>
      )}

      {magazine && access.canEdit && startable.length > 0 && (
        <div className={cn(dashCard, "mb-6")}>
          <p className={dashHeading}>Start an issue</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-text-muted uppercase">Month</span>
              <select className={cn(formControlSm, "w-auto")} value={chosen} onChange={(e) => setMonth(e.target.value)}>
                {startable.map((s) => (
                  <option key={s.month} value={s.month}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" disabled={pending} onClick={() => run(() => startMagazineIssue(chosen, false), (r) => router.push(`/company/magazine/${r.month}`))}>
              Start new issue
            </Button>
            {issues.length > 0 && (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => startMagazineIssue(chosen, true), (r) => router.push(`/company/magazine/${r.month}`))}>
                Start from a copy of {issues[0].label}
              </Button>
            )}
          </div>
          <p className="mt-2 text-[12px] text-text-muted">One issue a month. You can prepare the next two months early; each comes out from the first day of its month.</p>
        </div>
      )}

      {issues.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(330px,1fr))] gap-5 max-[480px]:grid-cols-1">
          {issues.map((i) => (
            <IssueCard
              key={i.id}
              issue={i}
              name={magazine!.name}
              canEdit={access.canEdit}
              pending={pending}
              onPublish={() => run(() => publishMagazineIssue(i.id))}
              onDelete={() => window.confirm(`Delete the ${i.label} issue and its ${i.pageCount} pages? This can't be undone.`) && run(() => deleteMagazineIssue(i.id))}
            />
          ))}
        </ul>
      ) : (
        <ol className="grid grid-cols-4 gap-4 max-[1000px]:grid-cols-2 max-[560px]:grid-cols-1">
          {STEPS.map(([title, text], n) => (
            <li key={title} className={cn(dashCard, "p-4")}>
              <p className="text-[13.5px] font-bold text-text-main">
                {n + 1}. {title}
              </p>
              <p className="mt-1 text-[12.5px] text-text-muted">{text}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function IssueCard({ issue, name, canEdit, pending, onPublish, onDelete }: { issue: OwnIssueRow; name: string; canEdit: boolean; pending: boolean; onPublish: () => void; onDelete: () => void }) {
  const s = ISSUE_STATE[issue.state];
  return (
    <li className={cn(dashCard, "flex gap-4 p-4 max-[480px]:p-4")}>
      <div className="w-[104px] shrink-0 self-start overflow-hidden rounded shadow ring-1 ring-black/10">
        <BusinessPageCanvas design={issue.cover} orgName={name} footer={null} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div>
          <p className="font-heading text-[15px] font-bold text-text-main">{issue.label}</p>
          <p className="truncate text-[12px] text-text-muted" title={issue.title}>
            {issue.title || "No title yet"} · {issue.pageCount} page{issue.pageCount === 1 ? "" : "s"}
          </p>
        </div>
        <span className={cn("self-start rounded-full px-2.5 py-0.5 text-[11px] font-bold", s.tone)}>{s.label}</span>
        <p className="text-[12px] text-text-muted">{issue.state === "approved" && !issue.canPublishNow ? `Approved. You can publish it from the first day of ${issue.label}.` : s.help}</p>
        {issue.state === "changes_requested" && issue.reviewNote && (
          <p className="text-[12px] text-text-main">
            <span className="font-semibold">MYHitch:</span> {issue.reviewNote}
          </p>
        )}
        {issue.takenDown && <p className="text-[12px] font-medium text-danger">Off the site until a new version is approved and published.</p>}
        {issue.online && issue.state !== "live" && <p className="text-[12px] text-text-muted">Readers still see the version you published before.</p>}
        {issue.publishedAt && (
          <p className="text-[11.5px] text-text-muted">
            First published <LocalTime iso={issue.publishedAt} dateOnly />
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {issue.state === "approved" && issue.canPublishNow && canEdit && (
            <Button size="sm" disabled={pending} onClick={onPublish}>
              {issue.publishedAt ? "Publish new version" : "Publish"}
            </Button>
          )}
          <Link href={`/company/magazine/${issue.month}`} className={buttonClasses(issue.state === "approved" ? "secondary" : "primary", "sm")}>
            {canEdit ? "Edit" : "View"}
          </Link>
          {issue.online && (
            <Link href={issue.href} className={buttonClasses("secondary", "sm")}>
              Read
            </Link>
          )}
          {canEdit && !issue.publishedAt && issue.state !== "submitted" && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={onDelete}>
              Delete
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
