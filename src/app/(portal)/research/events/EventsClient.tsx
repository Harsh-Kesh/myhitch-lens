"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/DashboardKit";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { EventView } from "@/lib/research/community";

import { createEventAction, deleteEventAction, enterChallengeAction } from "../actions";
import { Alert, fmtDate, Muted, Panel, Pill, useAction } from "../ui";

const KIND_NAMES = { webinar: "Webinar", workshop: "Workshop", challenge: "Challenge" } as const;

export function EventsClient({ events, papers, canCreate, isAdmin, entries, institution }: { events: EventView[]; papers: { id: string; title: string }[]; canCreate: boolean; isAdmin: boolean; entries: Record<string, { name: string; paperTitle: string | null; enteredAt: string }[]>; institution: string | null }) {
  const [showPast, setShowPast] = useState(false);
  const [now] = useState(() => Date.now());
  const isPast = (e: EventView) => {
    const end = e.endsAt ?? e.startsAt;
    return end ? new Date(end).getTime() < now - 24 * 3600_000 : false;
  };
  const list = events.filter((e) => showPast || !isPast(e));

  return (
    <div className="grid gap-5">
      {(canCreate || isAdmin) && <NewEvent canCreate={canCreate} isAdmin={isAdmin} institution={institution} />}
      <div className="flex justify-end">
        <label className="flex items-center gap-2 text-[12.5px] text-text-muted">
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Show past events
        </label>
      </div>
      {list.length === 0 ? <EmptyState text="Nothing scheduled right now." /> : list.map((e) => <EventCard key={e.id} e={e} papers={papers} past={isPast(e)} entries={entries[e.id]} canManage={canCreate || isAdmin} />)}
    </div>
  );
}

function EventCard({ e, papers, past, entries, canManage }: { e: EventView; papers: { id: string; title: string }[]; past: boolean; entries?: { name: string; paperTitle: string | null; enteredAt: string }[]; canManage: boolean }) {
  const act = useAction();
  const [paperId, setPaperId] = useState(e.myEntry?.paperId ?? papers[0]?.id ?? "");
  const [now] = useState(() => Date.now());
  const closed = e.kind === "challenge" && e.endsAt ? new Date(e.endsAt).getTime() < now : false;
  return (
    <Panel
      title={e.title}
      actions={
        <div className="flex items-center gap-2">
          <Pill tone={e.kind === "challenge" ? "warn" : "info"}>{KIND_NAMES[e.kind]}</Pill>
          <Pill tone="muted">{e.scope}</Pill>
          {past && <Pill tone="muted">Past</Pill>}
        </div>
      }
    >
      <p className="text-[12.5px] text-text-muted">
        {e.startsAt ? fmtDate(e.startsAt, true) : "Any time"}
        {e.endsAt ? ` – ${e.kind === "challenge" ? "closes " : ""}${fmtDate(e.endsAt, e.kind !== "challenge")}` : ""}
        {e.kind === "challenge" ? ` · ${e.entries} entr${e.entries === 1 ? "y" : "ies"}` : ""}
      </p>
      <p className="mt-2 text-[13.5px] leading-relaxed whitespace-pre-wrap text-text-main">{e.description}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {e.url && /^https:\/\//i.test(e.url) && (
          <a href={e.url} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-primary px-4 py-2 text-[12.5px] font-semibold text-text-inverse">
            {e.kind === "challenge" ? "Challenge details" : "Join / register"}
          </a>
        )}
        {e.kind === "challenge" && !closed && (
          <>
            {papers.length === 0 ? (
              <Muted>Start a paper to enter.</Muted>
            ) : (
              <>
                <select className={cn(formControl, "w-auto max-w-xs py-1.5")} value={paperId} onChange={(ev) => setPaperId(ev.target.value)} aria-label="Paper to enter">
                  {papers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <Button size="sm" disabled={act.pending || !paperId} onClick={() => void act.run(() => enterChallengeAction(e.id, paperId), { done: "Entered." })}>
                  {e.myEntry ? "Change entry" : "Enter"}
                </Button>
                {e.myEntry && (
                  <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void act.run(() => enterChallengeAction(e.id, null), { done: "Entry withdrawn." })}>
                    Withdraw
                  </Button>
                )}
              </>
            )}
          </>
        )}
        {e.myEntry && <Pill tone="good">You entered{e.myEntry.paperTitle ? `: ${e.myEntry.paperTitle}` : ""}</Pill>}
        {canManage && (
          <button type="button" className="ml-auto text-[12px] font-semibold text-danger" disabled={act.pending} onClick={() => window.confirm("Remove this event?") && void act.run(() => deleteEventAction(e.id))}>
            Remove
          </button>
        )}
      </div>
      {entries && entries.length > 0 && (
        <details className="mt-3 text-[12.5px]">
          <summary className="cursor-pointer font-semibold text-text-main">Entries ({entries.length})</summary>
          <ul className="mt-1 grid gap-0.5 text-text-muted">
            {entries.map((x, i) => (
              <li key={i}>
                {x.name}: {x.paperTitle || "Untitled paper"} · {fmtDate(x.enteredAt)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}

function NewEvent({ canCreate, isAdmin, institution }: { canCreate: boolean; isAdmin: boolean; institution: string | null }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: "webinar", title: "", description: "", url: "", startsAt: "", endsAt: "", global: !canCreate });
  const act = useAction();
  const toIso = (v: string) => (v ? new Date(v).toISOString() : "");
  if (!open)
    return (
      <div>
        <Button onClick={() => setOpen(true)}>+ Add an event</Button>
      </div>
    );
  return (
    <Panel title="Add a webinar, workshop or challenge">
      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <div>
          <label className={formLabel}>Type</label>
          <select className={formControl} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="webinar">Webinar</option>
            <option value="workshop">Workshop</option>
            <option value="challenge">Challenge</option>
          </select>
        </div>
        <div>
          <label className={formLabel}>For</label>
          <select className={formControl} value={f.global ? "all" : "mine"} onChange={(e) => setF({ ...f, global: e.target.value === "all" })}>
            {canCreate && <option value="mine">{institution ?? "My institution"}</option>}
            {isAdmin && <option value="all">All of Lens Academic</option>}
          </select>
        </div>
        <div className="col-span-2 max-[640px]:col-span-1">
          <label className={formLabel}>Title</label>
          <input className={formControl} value={f.title} maxLength={140} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </div>
        <div className="col-span-2 max-[640px]:col-span-1">
          <label className={formLabel}>Description</label>
          <textarea className={cn(formControl, "min-h-[90px]")} value={f.description} maxLength={4000} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
        <div>
          <label className={formLabel}>{f.kind === "challenge" ? "Opens" : "Starts"}</label>
          <input type="datetime-local" className={formControl} value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
        </div>
        <div>
          <label className={formLabel}>{f.kind === "challenge" ? "Closes (required)" : "Ends"}</label>
          <input type="datetime-local" className={formControl} value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
        </div>
        <div className="col-span-2 max-[640px]:col-span-1">
          <label className={formLabel}>Link (https://, optional)</label>
          <input className={formControl} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="Registration or meeting link" />
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button disabled={act.pending} onClick={() => void act.run(() => createEventAction({ ...f, startsAt: toIso(f.startsAt), endsAt: toIso(f.endsAt) }), { done: "Event added.", onOk: () => setOpen(false) })}>
          Add event
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}
