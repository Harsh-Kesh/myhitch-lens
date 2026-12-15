"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/DashboardKit";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { MIN_INTRO_CHARS, MIN_TOPIC_CHARS, STATUS_LABELS, isSupervisionStatus } from "@/lib/research/supervisionRules";

import {
  answerSupervisionAction,
  cancelSupervisionAction,
  requestSupervisionAction,
  setSupervisorProfileAction,
} from "../actions";
import { Alert, fmtDate, Muted, Panel, Pill, useAction, type Tone } from "../ui";

/** One supervision as the server lists it (lib/research/supervision.ts SupervisionItem). */
export interface Item {
  id: string;
  status: string;
  topic: string;
  message: string;
  answerNote: string | null;
  createdAt: string;
  answeredAt: string | null;
  lastMessageAt: string | null;
  otherName: string;
  paper: { id: string; title: string } | null;
  unread: number;
}

export interface Lecturer {
  userId: string;
  name: string;
  department: string | null;
  researchAreas: string[];
  acceptingStudents: boolean;
  request: { id: string; status: string } | null;
}

const STATUS_TONE: Record<string, Tone> = { pending: "warn", accepted: "good", declined: "bad", cancelled: "muted", ended: "muted" };

function StatusPill({ status, side }: { status: string; side: "student" | "lecturer" }) {
  const label = status === "pending" && side === "lecturer" ? "Waiting for you" : isSupervisionStatus(status) ? STATUS_LABELS[status] : status;
  return <Pill tone={STATUS_TONE[status] ?? "muted"}>{label}</Pill>;
}

function ChatLink({ item }: { item: Item }) {
  return (
    <Link href={`/research/supervision/${item.id}`} className={cn(buttonClasses(item.status === "accepted" ? "primary" : "secondary", "sm"), "relative")}>
      {item.status === "accepted" ? "Open chat" : "View chat"}
      {item.unread > 0 && (
        <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white" aria-label={`${item.unread} unread`}>
          {item.unread}
        </span>
      )}
    </Link>
  );
}

function PaperLine({ item }: { item: Item }) {
  if (!item.paper) return null;
  return (
    <p className="mt-1 text-[12.5px] text-text-muted">
      Paper:{" "}
      <Link href={`/research/${item.paper.id}`} className="font-semibold text-primary">
        {item.paper.title}
      </Link>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Students: find a supervisor, and their requests
// ---------------------------------------------------------------------------

export function FindSupervisor({ lecturers, papers }: { lecturers: Lecturer[]; papers: { id: string; title: string }[] }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return lecturers;
    return lecturers.filter((l) => {
      const hay = [l.name, l.department ?? "", ...l.researchAreas].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [q, lecturers]);

  return (
    <Panel
      title="Find a supervisor"
      actions={
        lecturers.length > 0 && (
          <input className={cn(formControl, "w-64 max-[560px]:w-full")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, department or area" aria-label="Search lecturers" />
        )
      }
    >
      {lecturers.length === 0 ? (
        <EmptyState text="Your university hasn't added any lecturers to Lens Academic yet. Ask your institution to invite them as Lecturers." />
      ) : shown.length === 0 ? (
        <Muted>No lecturer matches that search.</Muted>
      ) : (
        <ul className="grid grid-cols-2 gap-3 max-[860px]:grid-cols-1">
          {shown.map((l) => (
            <LecturerCardView key={l.userId} l={l} papers={papers} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function LecturerCardView({ l, papers }: { l: Lecturer; papers: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const [paperId, setPaperId] = useState("");
  const [message, setMessage] = useState("");
  const act = useAction();
  const topicShort = topic.trim().length < MIN_TOPIC_CHARS;
  const introLength = message.trim().length;
  const introShort = introLength < MIN_INTRO_CHARS;
  // Say why Send is greyed out, so a short intro doesn't look like a broken button.
  const missing = topicShort
    ? "Add your research topic."
    : introShort
      ? `Write a bit more in your introduction: at least ${MIN_INTRO_CHARS} characters (${introLength}/${MIN_INTRO_CHARS}).`
      : null;

  return (
    <li className="rounded-lg border border-line/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-text-main">{l.name}</p>
          {l.department && <p className="text-[12px] text-text-muted">{l.department}</p>}
        </div>
        {!l.acceptingStudents && <Pill tone="muted">Not taking students</Pill>}
      </div>
      {l.researchAreas.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {l.researchAreas.map((a) => (
            <Pill key={a} tone="info">
              {a}
            </Pill>
          ))}
        </div>
      )}

      {l.request ? (
        l.request.status === "accepted" ? (
          <Link href={`/research/supervision/${l.request.id}`} className={cn(buttonClasses("primary", "sm"), "mt-3")}>
            Open chat
          </Link>
        ) : (
          <p className="mt-3 text-[12.5px] text-text-muted">Request sent. You&apos;ll get a notification when they answer.</p>
        )
      ) : !l.acceptingStudents ? null : open ? (
        <div className="mt-3 grid gap-2">
          <input className={formControl} value={topic} maxLength={150} onChange={(e) => setTopic(e.target.value)} placeholder="Your research topic, e.g. Coastal erosion in NSW" aria-label="Research topic" />
          <select className={formControl} value={paperId} onChange={(e) => setPaperId(e.target.value)} aria-label="Paper to supervise">
            <option value="">No paper yet</option>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <textarea
            className={cn(formControl, "min-h-[96px]")}
            value={message}
            maxLength={2000}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Introduce yourself: your course, what you want to research and why you'd like them as your supervisor."
            aria-label="Message to the lecturer"
            aria-describedby={missing ? `request-hint-${l.userId}` : undefined}
          />
          {missing && (
            <p id={`request-hint-${l.userId}`} className="text-[12px] text-text-muted" aria-live="polite">
              {missing}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={act.pending || missing !== null}
              onClick={() => void act.run(() => requestSupervisionAction({ lecturerId: l.userId, paperId, topic, message }), { done: "Request sent." })}
            >
              Send request
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button className="mt-3" size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Request supervision
        </Button>
      )}
      <Alert error={act.error} notice={act.notice} />
    </li>
  );
}

export function StudentRequests({ items }: { items: Item[] }) {
  if (items.length === 0) return null;
  return (
    <Panel title="Your supervisors and requests">
      <ul className="grid gap-3">
        {items.map((i) => (
          <StudentRow key={i.id} item={i} />
        ))}
      </ul>
    </Panel>
  );
}

function StudentRow({ item }: { item: Item }) {
  const act = useAction();
  return (
    <li className="rounded-lg border border-line/70 p-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-text-main">{item.otherName}</span>
        <StatusPill status={item.status} side="student" />
        <span className="text-text-muted">{fmtDate(item.createdAt)}</span>
        <span className="ml-auto flex gap-2">
          {(item.status === "accepted" || item.status === "ended") && <ChatLink item={item} />}
          {item.status === "pending" && (
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void act.run(() => cancelSupervisionAction(item.id))}>
              Cancel request
            </Button>
          )}
        </span>
      </div>
      <p className="mt-1 text-text-main">{item.topic}</p>
      <PaperLine item={item} />
      {item.status === "declined" && item.answerNote && <p className="mt-1 text-text-muted">Their note: {item.answerNote}</p>}
      <Alert error={act.error} />
    </li>
  );
}

// ---------------------------------------------------------------------------
// Lecturers: their profile, requests to answer, and their students
// ---------------------------------------------------------------------------

export function SupervisorProfilePanel({ profile }: { profile: { acceptingStudents: boolean; researchAreas: string[] } }) {
  const [accepting, setAccepting] = useState(profile.acceptingStudents);
  const [areas, setAreas] = useState(profile.researchAreas.join(", "));
  const act = useAction();
  return (
    <Panel title="Your supervisor profile">
      <Muted>Students at your university see this when they choose a supervisor.</Muted>
      <label className="mt-3 flex items-center gap-2 text-[13px] text-text-main">
        <input type="checkbox" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} /> I&apos;m taking new students
      </label>
      <input
        className={cn(formControl, "mt-2")}
        value={areas}
        onChange={(e) => setAreas(e.target.value)}
        placeholder="Research areas, separated by commas: marine ecology, remote sensing, climate policy"
        aria-label="Research areas"
      />
      <Button
        className="mt-2"
        size="sm"
        disabled={act.pending}
        onClick={() =>
          void act.run(
            () =>
              setSupervisorProfileAction(
                accepting,
                areas
                  .split(",")
                  .map((a) => a.trim())
                  .filter(Boolean),
              ),
            { done: "Saved." },
          )
        }
      >
        Save
      </Button>
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}

export function LecturerRequests({ items }: { items: Item[] }) {
  const waiting = items.filter((i) => i.status === "pending");
  return (
    <Panel title="Supervision requests">
      {waiting.length === 0 ? (
        <Muted>No student is waiting for an answer.</Muted>
      ) : (
        <ul className="grid gap-3">
          {waiting.map((i) => (
            <RequestToAnswer key={i.id} item={i} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RequestToAnswer({ item }: { item: Item }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const act = useAction();
  return (
    <li className="rounded-lg border border-line/70 p-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-text-main">{item.otherName}</span>
        <span className="text-text-muted">{fmtDate(item.createdAt)}</span>
      </div>
      <p className="mt-1 font-semibold text-text-main">{item.topic}</p>
      <PaperLine item={item} />
      <p className="mt-2 whitespace-pre-wrap text-text-main">{item.message}</p>
      {declining ? (
        <div className="mt-3 grid gap-2">
          <textarea className={cn(formControl, "min-h-[70px]")} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the student, e.g. who might suit their topic better." aria-label="Note to the student" />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void act.run(() => answerSupervisionAction(item.id, false, note))}>
              Decline request
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setDeclining(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" disabled={act.pending} onClick={() => void act.run(() => answerSupervisionAction(item.id, true))}>
            Accept and open chat
          </Button>
          <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      )}
      {item.paper && !declining && <p className="mt-2 text-[12px] text-text-muted">Accepting makes you this paper&apos;s supervisor.</p>}
      <Alert error={act.error} />
    </li>
  );
}

export function LecturerStudents({ items }: { items: Item[] }) {
  const running = items.filter((i) => i.status === "accepted" || i.status === "ended");
  return (
    <Panel title="Students you supervise">
      {running.length === 0 ? (
        <Muted>When you accept a request, the student shows here with your chat.</Muted>
      ) : (
        <ul className="grid gap-3">
          {running.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/70 p-3 text-[13px]">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-text-main">{i.otherName}</span>
                  <StatusPill status={i.status} side="lecturer" />
                  {i.lastMessageAt && <span className="text-text-muted">Last message {fmtDate(i.lastMessageAt)}</span>}
                </div>
                <p className="mt-1 text-text-main">{i.topic}</p>
                <PaperLine item={i} />
              </div>
              <ChatLink item={i} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
