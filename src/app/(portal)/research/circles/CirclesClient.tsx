"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/DashboardKit";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { CircleView } from "@/lib/research/community";

import { addCircleMemberAction, createCircleAction, leaveCircleAction } from "../actions";
import { Alert, Muted, Panel, Pill, useAction } from "../ui";

export function CirclesClient({ circles, me, hasInstitution }: { circles: CircleView[]; me: string; hasInstitution: boolean }) {
  const [name, setName] = useState("");
  const act = useAction();
  return (
    <div className="grid gap-5">
      {hasInstitution ? (
        <Panel title="Start a circle">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act.run(() => createCircleAction(name), { done: "Circle created. Add classmates by email.", onOk: () => setName("") });
            }}
          >
            <input className={cn(formControl, "max-w-sm flex-1")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. PSYC3001 thesis group" />
            <Button type="submit" disabled={act.pending || name.trim().length < 3}>
              Create
            </Button>
          </form>
          <Alert error={act.error} notice={act.notice} />
        </Panel>
      ) : (
        <Muted>Peer review circles are for students and staff of a university on Lens Academic.</Muted>
      )}
      {circles.length === 0 ? (
        <EmptyState text="You aren't in any circles yet." />
      ) : (
        circles.map((c) => <Circle key={c.id} c={c} me={me} />)
      )}
    </div>
  );
}

function Circle({ c, me }: { c: CircleView; me: string }) {
  const [email, setEmail] = useState("");
  const act = useAction();
  const toReview = c.papers.filter((p) => p.ownerId !== me);
  return (
    <Panel
      title={c.name}
      actions={
        <button type="button" className="text-[12px] font-semibold text-danger" disabled={act.pending} onClick={() => window.confirm(`Leave "${c.name}"? Papers you shared leave with you.`) && void act.run(() => leaveCircleAction(c.id))}>
          Leave
        </button>
      }
    >
      <p className="mb-3 text-[12.5px] text-text-muted">
        {c.members.length} member{c.members.length === 1 ? "" : "s"}: {c.members.map((m) => (m.userId === me ? "you" : m.name)).join(", ")}
      </p>
      <p className="mb-1.5 text-[12px] font-semibold text-text-muted uppercase">Papers shared for review</p>
      {c.papers.length === 0 ? (
        <Muted>No papers shared yet. Share yours from its People tab.</Muted>
      ) : (
        <ul className="mb-3 grid gap-1.5">
          {c.papers.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 text-[13px]">
              <Link href={`/research/${p.id}`} className="font-semibold text-text-main hover:text-primary">
                {p.title}
              </Link>
              <span className="text-text-muted">by {p.ownerId === me ? "you" : p.ownerName}</span>
              <Pill tone="muted">
                {p.reviews} review{p.reviews === 1 ? "" : "s"}
              </Pill>
              {p.ownerId !== me && (p.reviewed ? <Pill tone="good">You reviewed it</Pill> : <Pill tone="warn">Needs your review</Pill>)}
            </li>
          ))}
        </ul>
      )}
      {toReview.some((p) => !p.reviewed) && <p className="mb-3 text-[12.5px] text-text-muted">Open a paper and use its Peer reviews tab: 5 points per review, 10 more if the author finds it helpful.</p>}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => addCircleMemberAction(c.id, email), { onOk: (r) => (setEmail(""), act.setNotice(`${r.name} added.`)) });
        }}
      >
        <input type="email" className={cn(formControl, "max-w-xs py-1.5")} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Classmate's email" />
        <Button size="sm" type="submit" disabled={act.pending || !email.trim() || c.members.length >= 12}>
          Add member
        </Button>
      </form>
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}
