"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import type { PaperView } from "@/lib/research/papers";

import { restoreVersionAction, versionSnapshotAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, useAction } from "../../ui";

type Snapshot = { number: number; label: string | null; title: string; abstract: string; sections: { heading: string; text: string }[] };

/** Version history: saved by hand, before sending to a supervisor or to publishing, and before a restore. */
export function VersionsTab({ view, editable, flush }: { view: PaperView; editable: boolean; flush: () => Promise<boolean> }) {
  const [open, setOpen] = useState<Snapshot | null>(null);
  const act = useAction();

  const show = (id: string) =>
    void act.run(
      async () => {
        const r = await versionSnapshotAction(view.id, id);
        return r.ok ? { ok: true as const, snap: r } : r;
      },
      { refresh: false, onOk: (r) => setOpen(r.snap) },
    );

  const restore = async (id: string, n: number) => {
    if (!window.confirm(`Restore version ${n}? Your current text is saved as a new version first, so nothing is lost.`)) return;
    await flush();
    const r = await act.run(() => restoreVersionAction(view.id, id), { refresh: false });
    if (r?.ok) window.location.reload();
  };

  return (
    <div className="grid gap-5">
      <Panel title={`Versions (${view.versions.length})`}>
        <Muted className="mb-3">A version is saved when you press Save version, when the paper goes to your supervisor or to publishing, and before any restore.</Muted>
        <Alert error={act.error} />
        {view.versions.length === 0 ? (
          <Muted>No versions yet.</Muted>
        ) : (
          <ul className="divide-y divide-line/60">
            {view.versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
                <span className="font-semibold text-text-main">v{v.number}</span>
                <span className="min-w-0 flex-1 truncate text-text-main">{v.label || "Saved version"}</span>
                <span className="text-text-muted">{v.words.toLocaleString("en-AU")} words</span>
                <span className="text-text-muted">{fmtDate(v.createdAt, true)}</span>
                <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => show(v.id)}>
                  View
                </Button>
                {editable && (
                  <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void restore(v.id, v.number)}>
                    Restore
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {open && (
        <Panel
          title={`Version ${open.number}${open.label ? `: ${open.label}` : ""}`}
          actions={
            <Button size="sm" variant="secondary" onClick={() => setOpen(null)}>
              Close
            </Button>
          }
        >
          <div className="grid gap-3 text-[13.5px] leading-relaxed text-text-main">
            <p className="font-heading text-[16px] font-semibold">{open.title || "Untitled paper"}</p>
            {open.abstract && <p className="text-text-muted">{open.abstract}</p>}
            {open.sections.map((s, i) => (
              <div key={i}>
                <p className="font-semibold">{s.heading}</p>
                <p className="whitespace-pre-wrap">{s.text || <span className="text-text-muted">(empty)</span>}</p>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}
