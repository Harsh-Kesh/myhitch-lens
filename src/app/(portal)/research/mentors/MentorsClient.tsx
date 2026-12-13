"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/DashboardKit";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

import { answerMentorRequestAction, requestMentorAction, setMentorOfferAction } from "../actions";
import { Alert, fmtDate, Muted, Panel, Pill, useAction } from "../ui";

type Req = { id: string; message: string; status: string; createdAt: string; name: string; email: string | null };

export function MentorsClient({
  mentors,
  offer,
  requests,
  hasInstitution,
}: {
  mentors: { userId: string; name: string; topics: string[]; department: string | null }[];
  offer: { canOffer: boolean; mentor: boolean; topics: string[] };
  requests: { sent: Req[]; received: Req[] };
  hasInstitution: boolean;
}) {
  if (!hasInstitution) return <Muted>Mentoring is for students and staff of a university on Lens Academic.</Muted>;
  return (
    <div className="grid gap-5">
      {offer.canOffer && <OfferPanel offer={offer} />}
      {offer.canOffer && requests.received.length > 0 && (
        <Panel title="Requests from students">
          <ul className="grid gap-3">
            {requests.received.map((r) => (
              <Received key={r.id} r={r} />
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Mentors at your university">
        {mentors.length === 0 ? (
          <EmptyState text="No one is offering mentoring yet." />
        ) : (
          <ul className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
            {mentors.map((m) => (
              <MentorCard key={m.userId} m={m} sent={requests.sent.some((r) => r.name === m.name && r.status === "open")} />
            ))}
          </ul>
        )}
      </Panel>
      {requests.sent.length > 0 && (
        <Panel title="Your requests">
          <ul className="grid gap-2">
            {requests.sent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="font-semibold text-text-main">{r.name}</span>
                <Pill tone={r.status === "accepted" ? "good" : r.status === "declined" ? "bad" : "warn"}>{r.status === "open" ? "Waiting" : r.status === "accepted" ? "Accepted" : "Declined"}</Pill>
                <span className="text-text-muted">{fmtDate(r.createdAt)}</span>
                {r.email && (
                  <a className="font-semibold text-primary" href={`mailto:${r.email}`}>
                    {r.email}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function MentorCard({ m, sent }: { m: { userId: string; name: string; topics: string[]; department: string | null }; sent: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const act = useAction();
  return (
    <li className="rounded-lg border border-line/70 p-3">
      <p className="font-semibold text-text-main">{m.name}</p>
      {m.department && <p className="text-[12px] text-text-muted">{m.department}</p>}
      <div className="mt-1.5 flex flex-wrap gap-1">
        {m.topics.map((t) => (
          <Pill key={t} tone="info">
            {t}
          </Pill>
        ))}
      </div>
      {sent ? (
        <p className="mt-2 text-[12.5px] text-text-muted">Request sent.</p>
      ) : open ? (
        <div className="mt-2">
          <textarea className={cn(formControl, "min-h-[80px]")} value={msg} maxLength={2000} onChange={(e) => setMsg(e.target.value)} placeholder="Introduce yourself and say what you'd like help with." />
          <div className="mt-2 flex gap-2">
            <Button size="sm" disabled={act.pending || msg.trim().length < 20} onClick={() => void act.run(() => requestMentorAction(m.userId, msg), { done: "Request sent." })}>
              Send
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => setOpen(true)}>
          Ask for mentoring
        </Button>
      )}
      <Alert error={act.error} notice={act.notice} />
    </li>
  );
}

function Received({ r }: { r: Req }) {
  const act = useAction();
  return (
    <li className="rounded-lg border border-line/70 p-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-text-main">{r.name}</span>
        <span className="text-text-muted">{fmtDate(r.createdAt)}</span>
        {r.status !== "open" && <Pill tone={r.status === "accepted" ? "good" : "bad"}>{r.status === "accepted" ? "Accepted" : "Declined"}</Pill>}
        {r.email && (
          <a className="font-semibold text-primary" href={`mailto:${r.email}`}>
            {r.email}
          </a>
        )}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-text-main">{r.message}</p>
      {r.status === "open" && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={act.pending} onClick={() => void act.run(() => answerMentorRequestAction(r.id, true))}>
            Accept (shares your emails)
          </Button>
          <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void act.run(() => answerMentorRequestAction(r.id, false))}>
            Decline
          </Button>
        </div>
      )}
      <Alert error={act.error} />
    </li>
  );
}

function OfferPanel({ offer }: { offer: { mentor: boolean; topics: string[] } }) {
  const [mentor, setMentor] = useState(offer.mentor);
  const [topics, setTopics] = useState(offer.topics.join(", "));
  const act = useAction();
  return (
    <Panel title="Offer mentoring">
      <label className="flex items-center gap-2 text-[13px] text-text-main">
        <input type="checkbox" checked={mentor} onChange={(e) => setMentor(e.target.checked)} /> List me as a mentor for students at my university
      </label>
      <input className={cn(formControl, "mt-2")} value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="Topics, separated by commas: qualitative methods, grant writing, careers in industry" />
      <Button
        className="mt-2"
        size="sm"
        disabled={act.pending}
        onClick={() =>
          void act.run(
            () =>
              setMentorOfferAction(
                mentor,
                topics
                  .split(",")
                  .map((t) => t.trim())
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
