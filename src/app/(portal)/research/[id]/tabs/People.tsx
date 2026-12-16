"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { ROLE_LABELS, type InstitutionRoleName } from "@/lib/institutionRules";
import type { PaperView } from "@/lib/research/papers";

import { addMemberAction, deletePaperAction, removeMemberAction, sharePaperWithCircleAction } from "../../actions";
import { Alert, Muted, Panel, Pill, useAction } from "../../ui";

const MEMBER_NAMES = { coauthor: "Co-author", supervisor: "Supervisor", co_supervisor: "Co-supervisor" } as const;

/** Co-authors, supervisors, and sharing with a peer review circle. */
export function PeopleTab({ view, supervisors, circles }: { view: PaperView; supervisors: { id: string; name: string; role: string }[]; circles: { id: string; name: string }[] }) {
  const router = useRouter();
  const manage = view.abilities.includes("manage_people");
  const [email, setEmail] = useState("");
  const [supervisorId, setSupervisorId] = useState("");
  const [role, setRole] = useState<"coauthor" | "supervisor" | "co_supervisor">("coauthor");
  const act = useAction();
  const circle = useAction();
  const remove = useAction();
  const [confirm, setConfirm] = useState("");
  const isOwner = view.myRole === "owner";
  const pickFromList = role !== "coauthor" && supervisors.length > 0;

  return (
    <div className="grid gap-5">
      <Panel title="People on this paper">
        <ul className="divide-y divide-line/60">
          <li className="flex items-center gap-3 py-2.5 text-[13px]">
            <span className="flex-1 font-semibold text-text-main">{view.owner.name}</span>
            <Pill tone="info">Author</Pill>
          </li>
          {view.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 py-2.5 text-[13px]">
              <span className="flex-1 font-semibold text-text-main">{m.name}</span>
              <Pill tone={m.role === "coauthor" ? "muted" : "warn"}>{MEMBER_NAMES[m.role]}</Pill>
              {(manage || m.userId === view.me) && (
                <button
                  type="button"
                  className="text-[12px] font-semibold text-danger"
                  disabled={act.pending}
                  onClick={async () => {
                    if (!window.confirm(m.userId === view.me ? "Leave this paper?" : `Remove ${m.name}?`)) return;
                    const r = await act.run(() => removeMemberAction(view.id, m.userId), { refresh: m.userId !== view.me });
                    if (r?.ok && m.userId === view.me) router.push("/research");
                  }}
                >
                  {m.userId === view.me ? "Leave" : "Remove"}
                </button>
              )}
            </li>
          ))}
        </ul>
        {manage && (
          <form
            className="mt-4 grid grid-cols-[1fr_180px_auto] items-end gap-2 max-[640px]:grid-cols-1"
            onSubmit={(e) => {
              e.preventDefault();
              // Supervisors are picked from the institution's staff list when there is one; co-authors by email.
              const who = pickFromList ? { userId: supervisorId } : { email };
              void act.run(() => addMemberAction(view.id, who, role), { onOk: (r) => (setEmail(""), setSupervisorId(""), act.setNotice(`${r.name} added.`)) });
            }}
          >
            {pickFromList ? (
              <div>
                <label className={formLabel}>Staff member</label>
                <select className={formControl} value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
                  <option value="">Choose a staff member…</option>
                  {supervisors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({ROLE_LABELS[s.role as InstitutionRoleName] ?? s.role})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className={formLabel}>Email of their Lens account</label>
                <input className={formControl} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@university.edu.au" />
              </div>
            )}
            <div>
              <label className={formLabel}>Role</label>
              <select className={formControl} value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                <option value="coauthor">Co-author</option>
                <option value="supervisor" disabled={!view.institution}>
                  Supervisor
                </option>
                <option value="co_supervisor" disabled={!view.institution}>
                  Co-supervisor
                </option>
              </select>
            </div>
            <Button type="submit" disabled={act.pending || (pickFromList ? !supervisorId : !email.trim())}>
              Add
            </Button>
          </form>
        )}
        {manage && (
          <Muted className="mt-2">
            Co-authors write with you. Supervisors read, comment, suggest edits, see the same health report and approve the paper.
            {view.institution ? ` Supervisors must be staff of ${view.institution.name} on Lens Academic.` : " Supervisors are available when your university is on Lens Academic."}
          </Muted>
        )}
        <Alert error={act.error} notice={act.notice} />
      </Panel>

      {manage && (
        <Panel title="Peer review circle">
          <Muted className="mb-3">Share the paper with your peer review circle: classmates read it and give structured feedback, and earn Contributor Score points for helpful reviews.</Muted>
          {circles.length === 0 ? (
            <Muted>You aren&apos;t in a circle yet. Start one under Research Studio → Circles.</Muted>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select className={cn(formControl, "w-auto")} value={view.circleId ?? ""} disabled={circle.pending} onChange={(e) => void circle.run(() => sharePaperWithCircleAction(view.id, e.target.value || null), { done: e.target.value ? "Shared with the circle." : "No longer shared." })}>
                <option value="">Not shared</option>
                {circles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Alert error={circle.error} notice={circle.notice} />
        </Panel>
      )}

      {isOwner && (
        <Panel title="Delete this paper">
          <Muted className="mb-3">
            Deletes the paper with its references, versions, comments, files and health reports. It can&apos;t be undone. An article you already sent to publishing stays in your articles.
          </Muted>
          <div className="flex flex-wrap items-center gap-2">
            <input className={cn(formControl, "w-auto min-w-[220px]")} placeholder='Type "delete" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <Button
              size="sm"
              variant="secondary"
              className="text-red-600"
              disabled={confirm.trim().toLowerCase() !== "delete" || remove.pending}
              onClick={() => void remove.run(() => deletePaperAction(view.id), { refresh: false, onOk: () => router.push("/research") })}
            >
              {remove.pending ? "Deleting..." : "Delete paper"}
            </Button>
          </div>
          <Alert error={remove.error} />
        </Panel>
      )}
    </div>
  );
}
