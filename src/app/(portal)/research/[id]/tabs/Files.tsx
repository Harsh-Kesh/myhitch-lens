"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { fmtDate, fmtSize, Alert, Muted, Panel } from "../../ui";
import type { PaperView } from "@/lib/research/papers";

import { uploadPaperFile } from "./Figures";

/** Supporting files: data, survey instruments, ethics approval, slides. */
export function FilesTab({ view, editable }: { view: PaperView; editable: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: string) => {
    if (!window.confirm("Delete this file?")) return;
    setBusy(true);
    const res = await fetch(`/api/research/${view.id}/files?file=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) setError("Couldn't delete the file.");
    else router.refresh();
  };

  return (
    <Panel
      title={`Supporting files (${view.files.length})`}
      actions={
        editable && (
          <label className="cursor-pointer rounded-lg bg-primary px-4 py-2 text-[12.5px] font-semibold text-text-inverse">
            <input
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp,.gif,.pptx,.zip"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true);
                setError(null);
                const r = await uploadPaperFile(view.id, f, "file");
                setBusy(false);
                if (r.ok) router.refresh();
                else setError(r.error);
              }}
            />
            {busy ? "Uploading…" : "Upload a file"}
          </label>
        )
      }
    >
      <Muted className="mb-3">Data sets, survey instruments, ethics approval letters, slides or posters (up to 10 MB each). Your co-authors and supervisors can open them; peer reviewers can&apos;t.</Muted>
      <Alert error={error} />
      {view.files.length === 0 ? (
        <Muted>No files yet.</Muted>
      ) : (
        <ul className="divide-y divide-line/60">
          {view.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
              <a href={f.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-semibold text-primary hover:underline">
                {f.name}
              </a>
              <span className="text-text-muted">{fmtSize(f.size)}</span>
              <span className="text-text-muted">{fmtDate(f.createdAt)}</span>
              {editable && (
                <button type="button" className="text-[12px] font-semibold text-danger" disabled={busy} onClick={() => void remove(f.id)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
