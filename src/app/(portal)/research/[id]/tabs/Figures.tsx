"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { PaperView } from "@/lib/research/papers";
import { placedFigureLabels, renderPaper, type PaperFigure } from "@/lib/research/render";

import { Alert, Muted, Panel, Pill } from "../../ui";
import type { LocalDoc } from "../Workspace";

const newId = () => Math.random().toString(36).slice(2, 10);

/** Upload a file to the paper; returns its URL. Shared with the Files tab. */
export async function uploadPaperFile(paperId: string, file: File, purpose: "figure" | "file"): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("purpose", purpose);
  try {
    const res = await fetch(`/api/research/${paperId}/files`, { method: "POST", body: fd });
    const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (!res.ok || !body?.url) return { ok: false, error: body?.error ?? "The upload failed." };
    return { ok: true, url: body.url };
  } catch {
    return { ok: false, error: "The upload failed. Check your connection." };
  }
}

export function FiguresTab({ view, doc, update, editable }: { view: PaperView; doc: LocalDoc; update: (p: Partial<LocalDoc>) => void; editable: boolean }) {
  const placed = placedFigureLabels(doc.sections);
  const numbers = renderPaper({ ...doc, references: [], citationStyle: "apa" }).figureNumbers;
  const setFig = (id: string, patch: Partial<PaperFigure>) => update({ figures: doc.figures.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const add = (kind: "figure" | "table") => {
    const prefix = kind === "table" ? "table" : "figure";
    let n = doc.figures.length + 1;
    while (doc.figures.some((f) => f.label === `${prefix}${n}`)) n++;
    update({ figures: [...doc.figures, { id: newId(), kind, label: `${prefix}${n}`, caption: "", ...(kind === "table" ? { rows: [["Column 1", "Column 2"], ["", ""]] } : {}) }] });
  };

  return (
    <div className="grid gap-5">
      <Panel
        title="Figures and tables"
        actions={
          editable && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => add("figure")}>
                + Figure
              </Button>
              <Button size="sm" variant="secondary" onClick={() => add("table")}>
                + Table
              </Button>
            </div>
          )
        }
      >
        <Muted>
          Each figure and table gets a number in the order you place it in the text. Place it with the Figure / table button in the Write tab, and refer to it in a sentence (“as shown in Figure 2”). Captions should say what the reader sees and where it came from.
        </Muted>
      </Panel>
      {doc.figures.length === 0 && <Muted className="px-1">No figures or tables yet.</Muted>}
      {doc.figures.map((f) => (
        <FigureCard key={f.id} paperId={view.id} f={f} number={numbers.get(f.label) ?? ""} placed={placed.includes(f.label)} editable={editable} taken={doc.figures.filter((x) => x.id !== f.id).map((x) => x.label)} set={(p) => setFig(f.id, p)} remove={() => update({ figures: doc.figures.filter((x) => x.id !== f.id) })} />
      ))}
    </div>
  );
}

function FigureCard({ paperId, f, number, placed, editable, taken, set, remove }: { paperId: string; f: PaperFigure; number: string; placed: boolean; editable: boolean; taken: string[]; set: (p: Partial<PaperFigure>) => void; remove: () => void }) {
  const [label, setLabel] = useState(f.label);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const labelOk = /^[\w-]{1,40}$/.test(label) && !taken.includes(label);
  const rows = f.rows ?? [];

  const setCell = (r: number, c: number, v: string) => set({ rows: rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });

  return (
    <section className="rounded-xl border border-line/60 bg-bg-secondary p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="font-heading text-[15px] font-semibold text-text-main">{number}</span>
        <Pill tone={placed ? "good" : "warn"}>{placed ? "Placed in text" : "Not placed: prints at the end"}</Pill>
        <span className="font-mono text-[11.5px] text-text-muted">
          [[{f.kind === "table" ? "tab" : "fig"}:{f.label}]]
        </span>
        {editable && (
          <button
            type="button"
            className="ml-auto text-[12px] font-semibold text-danger"
            onClick={() => {
              if (window.confirm(`Delete ${number}?`)) remove();
            }}
          >
            Delete
          </button>
        )}
      </div>
      <div className="grid grid-cols-[160px_1fr] gap-3 max-[640px]:grid-cols-1">
        <div>
          <label className={formLabel}>Label</label>
          <input
            className={cn(formControl, "py-1.5 font-mono", !labelOk && "border-danger")}
            value={label}
            readOnly={!editable}
            onChange={(e) => {
              setLabel(e.target.value);
              if (/^[\w-]{1,40}$/.test(e.target.value) && !taken.includes(e.target.value)) set({ label: e.target.value });
            }}
          />
          {!labelOk && <p className="mt-1 text-[11px] text-danger">Letters, digits, - and _; must be unique.</p>}
          {placed && label !== f.label && <p className="mt-1 text-[11px] text-warning">Update the tokens in your text too.</p>}
        </div>
        <div>
          <label className={formLabel}>Caption</label>
          <input className={cn(formControl, "py-1.5")} value={f.caption} readOnly={!editable} maxLength={600} placeholder="What the reader sees" onChange={(e) => set({ caption: e.target.value })} />
        </div>
      </div>
      <div className="mt-3">
        <label className={formLabel}>Source (optional)</label>
        <input className={cn(formControl, "py-1.5")} value={f.source ?? ""} readOnly={!editable} maxLength={300} placeholder="e.g. Adapted from Smith (2020), CC BY 4.0" onChange={(e) => set({ source: e.target.value || undefined })} />
      </div>

      {f.kind === "figure" ? (
        <div className="mt-3">
          {f.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.imageUrl} alt={f.caption} className="max-h-72 rounded-lg border border-line/60" />
          ) : (
            <Muted>No image yet.</Muted>
          )}
          {editable && (
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-primary">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setUploading(true);
                  setError(null);
                  const r = await uploadPaperFile(paperId, file, "figure");
                  setUploading(false);
                  if (r.ok) set({ imageUrl: r.url });
                  else setError(r.error);
                }}
              />
              {uploading ? "Uploading…" : f.imageUrl ? "Replace image" : "Upload image (PNG, JPG, WebP, up to 10 MB)"}
            </label>
          )}
          <Alert error={error} />
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="border-collapse text-[13px]">
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className="border border-line p-0">
                      <input className={cn("w-36 bg-transparent px-2 py-1 outline-none focus:bg-primary-glow", r === 0 && "font-semibold")} value={cell} readOnly={!editable} onChange={(e) => setCell(r, c, e.target.value)} aria-label={`Row ${r + 1}, column ${c + 1}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={rows.length >= 60} onClick={() => set({ rows: [...rows, new Array(rows[0]?.length ?? 2).fill("")] })}>
                + Row
              </Button>
              <Button size="sm" variant="secondary" disabled={(rows[0]?.length ?? 0) >= 12} onClick={() => set({ rows: rows.map((row, i) => [...row, i === 0 ? `Column ${row.length + 1}` : ""]) })}>
                + Column
              </Button>
              <Button size="sm" variant="secondary" disabled={rows.length <= 2} onClick={() => set({ rows: rows.slice(0, -1) })}>
                − Row
              </Button>
              <Button size="sm" variant="secondary" disabled={(rows[0]?.length ?? 0) <= 1} onClick={() => set({ rows: rows.map((row) => row.slice(0, -1)) })}>
                − Column
              </Button>
              <PasteTable onRows={(rs) => set({ rows: rs })} />
            </div>
          )}
          <p className="mt-1 text-[11.5px] text-text-muted">The first row is the header.</p>
        </div>
      )}
    </section>
  );
}

/** Paste cells copied from Excel or Google Sheets (tab-separated). */
function PasteTable({ onRows }: { onRows: (rows: string[][]) => void }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        const text = window.prompt("Paste cells copied from a spreadsheet (they replace the table):");
        if (!text?.trim()) return;
        const rows = text
          .replace(/\r/g, "")
          .split("\n")
          .filter((l) => l.trim())
          .slice(0, 60)
          .map((l) => l.split("\t").slice(0, 12));
        const width = Math.max(...rows.map((r) => r.length));
        onRows(rows.map((r) => [...r, ...new Array(width - r.length).fill("")]));
      }}
    >
      Paste from spreadsheet
    </Button>
  );
}
