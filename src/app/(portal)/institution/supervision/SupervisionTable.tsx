"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { InstitutionSupervisionRow, LecturerOption } from "@/lib/research/supervisionAdmin";

import { endSupervisionAsAdmin, reassignSupervisionAsAdmin } from "../actions";

const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "—");

/** One group of supervisions, with End and Reassign for each running or waiting one. */
export function SupervisionTable({
  rows,
  lecturers,
  empty,
  readOnly = false,
}: {
  rows: InstitutionSupervisionRow[];
  lecturers: LecturerOption[];
  empty: string;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reassigning, setReassigning] = useState<string | null>(null);
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function run(action: () => Promise<{ ok: true } | { error: string }>, okText: string) {
    setMessage(null);
    startTransition(async () => {
      const res = await action();
      if ("error" in res) setMessage({ ok: false, text: res.error });
      else {
        setMessage({ ok: true, text: okText });
        setReassigning(null);
        setChoice("");
      }
      router.refresh();
    });
  }

  if (rows.length === 0) return <p className="p-4 text-center text-[13px] text-text-muted">{empty}</p>;

  return (
    <div>
      {message && (
        <p className={cn("mb-3 rounded-md border px-3 py-2 text-[12.5px]", message.ok ? "border-line bg-bg-tertiary text-text-main" : "border-danger/40 bg-danger/5 text-danger")} role="status">
          {message.text}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-[12.5px]">
          <thead className="border-b border-line text-[11px] tracking-wide text-text-muted uppercase">
            <tr>
              <th className="px-2 py-2 font-semibold">Student</th>
              <th className="px-2 py-2 font-semibold">Lecturer</th>
              <th className="px-2 py-2 font-semibold">Topic</th>
              <th className="px-2 py-2 font-semibold">Since</th>
              <th className="px-2 py-2 font-semibold">Last message</th>
              {!readOnly && <th className="px-2 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line/60 align-top last:border-0">
                <td className="px-2 py-2 font-semibold text-text-main">{r.studentName}</td>
                <td className="px-2 py-2 text-text-main">{r.lecturerName}</td>
                <td className="px-2 py-2 text-text-muted">
                  {r.topic}
                  {r.paperTitle && <span className="block text-[11.5px]">Paper: {r.paperTitle}</span>}
                </td>
                <td className="px-2 py-2 whitespace-nowrap text-text-muted">{day(r.answeredAt ?? r.createdAt)}</td>
                <td className="px-2 py-2 whitespace-nowrap text-text-muted">{day(r.lastMessageAt)}</td>
                {!readOnly && (
                  <td className="px-2 py-2">
                    {reassigning === r.id ? (
                      <div className="flex min-w-[220px] flex-col gap-2">
                        <select className={cn(formControl, "py-1.5")} value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="New lecturer">
                          <option value="">Choose a lecturer…</option>
                          {lecturers
                            .filter((l) => l.userId !== r.lecturerId)
                            .map((l) => (
                              <option key={l.userId} value={l.userId}>
                                {l.name}
                                {l.acceptingStudents ? "" : " (not taking students)"}
                              </option>
                            ))}
                        </select>
                        <div className="flex gap-2">
                          <Button size="sm" disabled={pending || !choice} onClick={() => run(() => reassignSupervisionAsAdmin(r.id, choice), "Reassigned. Everyone involved was told.")}>
                            Reassign
                          </Button>
                          <Button size="sm" variant="secondary" disabled={pending} onClick={() => { setReassigning(null); setChoice(""); }}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" disabled={pending || lecturers.length < 2} onClick={() => { setReassigning(r.id); setChoice(""); }}>
                          Reassign
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="hover:border-danger hover:bg-danger"
                          disabled={pending}
                          onClick={() =>
                            window.confirm(r.status === "accepted" ? `End ${r.studentName}'s supervision with ${r.lecturerName}?` : `Close ${r.studentName}'s request to ${r.lecturerName}?`) &&
                            run(() => endSupervisionAsAdmin(r.id), r.status === "accepted" ? "Supervision ended." : "Request closed.")
                          }
                        >
                          {r.status === "accepted" ? "End" : "Close"}
                        </Button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
