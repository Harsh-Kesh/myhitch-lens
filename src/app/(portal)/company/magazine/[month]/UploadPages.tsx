"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { uploadedPage, type PageDesign } from "@/lib/businessPageDesign";
import { cn } from "@/lib/cn";
import { pageName } from "@/lib/companyMagazineRules";

import { filePages, UPLOAD_TYPES } from "./filePages";

/** Pages stored at the same time. */
const AT_ONCE = 3;

type Where = "after" | "replace" | "all";

/**
 * Brings in a design made outside Lens (Canva, InDesign, Word saved as PDF, …): each page of a PDF, and each picture,
 * becomes one full page of the issue. The browser draws the pages, so the file itself is never sent.
 */
export function UploadPages({ cur, count, place }: { cur: number; count: number; place: (pages: PageDesign[], where: Where) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [ready, setReady] = useState<PageDesign[]>([]);
  const [problems, setProblems] = useState<string[]>([]);

  async function read(files: File[]) {
    setProblems([]);
    setReady([]);
    cancelled.current = false;
    const made: PageDesign[] = [];
    const failed: string[] = [];
    let done = 0;
    let total = 0;
    try {
      const jobs = new Set<Promise<void>>();
      for await (const page of filePages(files, (n) => setProgress({ done, total: (total = n) }), (name, why) => failed.push(`${name}: ${why}`))) {
        if (cancelled.current) break;
        const at = page.index;
        const job = store(page.blob, page.label)
          .then((r) => {
            if ("error" in r) failed.push(`${page.label}: ${r.error}`);
            else made[at] = uploadedPage(r.url, page.label);
            setProgress({ done: ++done, total });
          })
          .finally(() => jobs.delete(job));
        jobs.add(job);
        if (jobs.size >= AT_ONCE) await Promise.race(jobs);
      }
      await Promise.all(jobs);
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
    if (!cancelled.current) setReady(made.filter(Boolean));
    setProblems(failed.slice(0, 8));
  }

  function use(where: Where) {
    if (where === "all" && !window.confirm(`Replace all ${count} pages of this issue with the ${ready.length} uploaded ones? You can undo this.`)) return;
    place(ready, where);
    setReady([]);
  }

  return (
    <div className="flex flex-col gap-3 text-[12.5px]">
      <p className="text-text-muted">Made your magazine somewhere else? Upload it as a PDF, or as pictures (JPG, PNG, WebP). Every page becomes one full page here, and you can still put text, buttons or links on top.</p>
      <label
        className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-primary/50 bg-primary-glow px-4 py-6 text-center", progress && "pointer-events-none opacity-60")}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const files = Array.from(e.dataTransfer.files);
          if (files.length && !progress) void read(files);
        }}
      >
        <span className="text-[13px] font-semibold text-primary">Choose a PDF or pictures</span>
        <span className="text-text-muted">or drop them here. A4 portrait fits best.</span>
        <input
          ref={input}
          type="file"
          multiple
          accept={UPLOAD_TYPES.join(",")}
          className="sr-only"
          disabled={!!progress}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) void read(files);
          }}
        />
      </label>

      {progress && (
        <div className="flex items-center gap-3" role="status">
          <div className="h-2 flex-1 overflow-hidden rounded bg-bg-tertiary">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 4}%` }} />
          </div>
          <span className="text-text-muted">{progress.total ? `${progress.done} of ${progress.total} pages` : "Opening…"}</span>
          <Button size="sm" variant="secondary" onClick={() => (cancelled.current = true)}>
            Stop
          </Button>
        </div>
      )}

      {ready.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-bg-primary p-3">
          <p className="font-semibold text-text-main">
            {ready.length} page{ready.length === 1 ? " is" : "s are"} ready. Where should {ready.length === 1 ? "it" : "they"} go?
          </p>
          <Button size="sm" onClick={() => use("after")}>
            Add after {pageName(cur).toLowerCase()}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => use("replace")}>
            Put in place of {pageName(cur).toLowerCase()}
          </Button>
          {ready.length > 1 && (
            <Button size="sm" variant="secondary" onClick={() => use("all")}>
              Use as the whole issue (first page is the cover)
            </Button>
          )}
        </div>
      )}

      {problems.length > 0 && (
        <ul className="list-disc rounded-md border border-danger/40 bg-danger/8 py-2 pr-3 pl-7 text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <p className="text-[11.5px] text-text-muted">MYHitch&apos;s check reads the words in your pictures too. Save the issue after adding the pages.</p>
    </div>
  );
}

async function store(blob: Blob, label: string): Promise<{ url: string } | { error: string }> {
  const body = new FormData();
  body.append("file", new File([blob], `${label}.jpg`, { type: "image/jpeg" }));
  try {
    const res = await fetch("/api/company/magazine/page-image", { method: "POST", body });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    return res.ok && data.url ? { url: data.url } : { error: data.error ?? "the upload failed" };
  } catch {
    return { error: "the connection dropped" };
  }
}
