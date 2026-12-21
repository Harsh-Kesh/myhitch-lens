"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore, useTransition } from "react";

import { BusinessPageCanvas, type InlineField } from "@/components/business/BusinessPageCanvas";
import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formLabel } from "@/components/ui/Form";
import { ViewHeader } from "@/components/ui/ViewHeader";
import type { StudioState } from "@/lib/businessMagazine";
import {
  BLOCK_GROUPS,
  BLOCK_LABELS,
  FREE_TYPES,
  MAX_BLOCKS,
  newBlock,
  newBlockId,
  newFreeBlock,
  PAGE_WIDTH,
  submitProblems,
  type Block,
  type BlockType,
  type FreePos,
  type PageDesign,
} from "@/lib/businessPageDesign";
import { cn } from "@/lib/cn";

import { saveMagazinePage, sendMagazinePage, withdrawMagazinePage } from "./actions";
import { BlockEditor, BoxEditor, Choice, IconBtn, StyleEditor, TemplatePicker, WIDTH_OPTIONS } from "./StudioEditors";

type Status = StudioState["page"]["status"];

const STATUS: Record<Status, { label: string; tone: string; help: string }> = {
  new: { label: "Not started", tone: "bg-bg-tertiary text-text-muted", help: "Design your page, save it, then send it to MYHitch." },
  draft: { label: "Draft", tone: "bg-bg-tertiary text-text-muted", help: "Saved, not sent yet. Send it to MYHitch when it's ready." },
  submitted: { label: "With MYHitch", tone: "bg-amber-100 text-amber-800", help: "MYHitch is reviewing your page. Changing it takes it back to draft." },
  changes_requested: { label: "Changes requested", tone: "bg-red-100 text-red-700", help: "MYHitch asked for changes. Update the page and send it again." },
  approved: { label: "Approved", tone: "bg-emerald-100 text-emerald-800", help: "Approved for this issue. Changing it means MYHitch reviews it again." },
};

// ---------------------------------------------------------------------------
// Undo / redo: every change goes through this reducer. Typing into the same field within a second counts as one
// step, so Undo takes back a word or a burst of typing rather than one letter.
// ---------------------------------------------------------------------------

interface History {
  design: PageDesign;
  past: PageDesign[];
  future: PageDesign[];
  key: string | null;
  at: number;
}
type HistoryAction = { t: "change"; fn: (d: PageDesign) => PageDesign; key?: string; at: number } | { t: "undo" } | { t: "redo" } | { t: "load"; design: PageDesign };

function historyReducer(s: History, a: HistoryAction): History {
  switch (a.t) {
    case "change": {
      const design = a.fn(s.design);
      if (design === s.design) return s;
      const merge = !!a.key && a.key === s.key && a.at - s.at < 1000;
      return { design, past: merge ? s.past : [...s.past.slice(-99), s.design], future: [], key: a.key ?? null, at: a.at };
    }
    case "undo":
      if (!s.past.length) return s;
      return { design: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.design, ...s.future], key: null, at: 0 };
    case "redo":
      if (!s.future.length) return s;
      return { design: s.future[0], past: [...s.past, s.design], future: s.future.slice(1), key: null, at: 0 };
    case "load":
      return { ...s, design: a.design, key: null };
  }
}

// ---------------------------------------------------------------------------
// A copy of unsaved work in this browser, so a closed tab or a crash doesn't lose it. What was there when the
// studio opened is read once (later writes are this session's own).
// ---------------------------------------------------------------------------

const openedBackup = new Map<string, string | null>();
function readOpenedBackup(key: string): string | null {
  if (!openedBackup.has(key)) {
    let v: string | null = null;
    try {
      v = window.localStorage.getItem(key);
    } catch {}
    openedBackup.set(key, v);
  }
  return openedBackup.get(key) ?? null;
}
const noSubscribe = () => () => {};

function parseBackup(raw: string | null): { design: PageDesign; at: number } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { design?: PageDesign; at?: number };
    if (!v.design || !Array.isArray(v.design.blocks) || typeof v.design.theme !== "object" || typeof v.at !== "number") return null;
    return { design: v.design, at: v.at };
  } catch {
    return null;
  }
}

/** Blocks that keep a set height when placed freely (their picture fills it); the rest grow with their words. */
const FIXED_HEIGHT = new Set<BlockType>(["image", "logo", "hero", "shape", "video"]);

/** Where block [id] is drawn on the page now, in page pixels, so switching it to free placement keeps it in place. */
function measureOnPage(id: string, type: BlockType): FreePos | null {
  const page = document.querySelector<HTMLElement>("[data-bzp-page]");
  const el = page?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
  if (!page || !el) return null;
  const p = page.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const k = p.width / PAGE_WIDTH;
  if (!k) return null;
  return {
    x: Math.round((r.left - p.left) / k),
    y: Math.round((r.top - p.top) / k),
    w: Math.max(24, Math.round(r.width / k)),
    h: FIXED_HEIGHT.has(type) ? Math.max(4, Math.round(r.height / k)) : null,
    rotate: 0,
  };
}

const isTyping = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export function MagazineStudio({ state }: { state: StudioState }) {
  const router = useRouter();
  const { access, page, history, lastDesign } = state;
  const [hist, dispatch] = useReducer(historyReducer, { design: page.design, past: [], future: [], key: null, at: 0 });
  const design = hist.design;
  const [saved, setSaved] = useState<string>(() => JSON.stringify(page.design));
  const [status, setStatus] = useState<Status>(page.status);
  const [selected, setSelected] = useState<string | null>(page.design.blocks[0]?.id ?? null);
  const [tab, setTab] = useState<"blocks" | "style" | "templates">("blocks");
  const [blockTab, setBlockTab] = useState<"content" | "box">("content");
  const [showAdd, setShowAdd] = useState(false);
  const [preview, setPreview] = useState(false);
  const [zoom, setZoom] = useState<"fit" | "large">("fit");
  const [overflow, setOverflow] = useState(false);
  const [drag, setDrag] = useState<{ id: string; over: number | null } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty = JSON.stringify(design) !== saved;
  // A page never saved (the starter design) can be saved as it is.
  const canSave = dirty || status === "new";
  const problems = useMemo(() => submitProblems(design), [design]);
  const editable = access.canEdit;
  const editing = editable && !preview;

  // ---- Backup of unsaved work ----
  const backupKey = `lens-business-page:${access.orgId}:${page.month}`;
  const openedRaw = useSyncExternalStore(noSubscribe, () => readOpenedBackup(backupKey), () => null);
  const [backupHandled, setBackupHandled] = useState(false);
  const backup = useMemo(() => parseBackup(openedRaw), [openedRaw]);
  const offerRestore =
    editable &&
    !backupHandled &&
    !!backup &&
    JSON.stringify(backup.design) !== JSON.stringify(page.design) &&
    backup.at > (page.updatedAt ? Date.parse(page.updatedAt) : 0);

  useEffect(() => () => void openedBackup.delete(backupKey), [backupKey]);
  useEffect(() => {
    if (!editable || offerRestore) return;
    const t = window.setTimeout(() => {
      try {
        if (dirty) window.localStorage.setItem(backupKey, JSON.stringify({ design, at: Date.now() }));
        else window.localStorage.removeItem(backupKey);
      } catch {}
    }, 600);
    return () => window.clearTimeout(t);
  }, [design, dirty, editable, backupKey, offerRestore]);

  // Don't lose unsaved work by closing the tab.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- Changes ----
  const update = useCallback((fn: (d: PageDesign) => PageDesign, key?: string) => {
    setMessage(null);
    dispatch({ t: "change", fn, key, at: Date.now() });
  }, []);
  const setBlock = useCallback(
    (id: string, patch: Record<string, unknown>, key?: string) => update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)) }), key),
    [update],
  );
  const onFreeChange = useCallback(
    (id: string, free: FreePos) => update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? ({ ...b, style: { ...b.style, free } } as Block) : b)) }), `${id}:free`),
    [update],
  );
  const onInlineEdit = useCallback((id: string, field: InlineField, value: string) => setBlock(id, { [field]: value }, `${id}:${field}`), [setBlock]);

  function addBlock(type: BlockType) {
    if (design.blocks.length >= MAX_BLOCKS) return setMessage({ kind: "error", text: `A page can have up to ${MAX_BLOCKS} blocks.` });
    const block = newBlock(type);
    update((d) => {
      const at = selected ? d.blocks.findIndex((b) => b.id === selected) + 1 : d.blocks.length;
      const blocks = [...d.blocks];
      blocks.splice(at > 0 ? at : d.blocks.length, 0, block);
      return { ...d, blocks };
    });
    setSelected(block.id);
    setBlockTab("content");
    setShowAdd(false);
  }
  /** A block dropped on top of everything, in the middle of the page, ready to drag where it should go. */
  function addFree(type: BlockType) {
    if (design.blocks.length >= MAX_BLOCKS) return setMessage({ kind: "error", text: `A page can have up to ${MAX_BLOCKS} blocks.` });
    const offset = (design.blocks.filter((b) => b.style.free).length % 6) * 24;
    const block = newFreeBlock(type, PAGE_WIDTH / 2 + offset, 360 + offset);
    update((d) => ({ ...d, blocks: [...d.blocks, block] }));
    setSelected(block.id);
    setBlockTab("content");
    setShowAdd(false);
  }
  /** Switches [block] between the column flow and free placement, keeping it where it is on the page. */
  function setPlacement(block: Block, free: boolean) {
    if (!free) return setBlock(block.id, { style: { ...block.style, free: null } });
    const at = measureOnPage(block.id, block.type) ?? newFreeBlock(block.type).style.free!;
    setBlock(block.id, { style: { ...block.style, free: at } });
  }
  /** Free blocks later in the list are drawn on top. */
  function toFront(id: string) {
    moveTo(id, design.blocks.length);
  }
  function toBack(id: string) {
    moveTo(id, 0);
  }
  function nudge(id: string, dx: number, dy: number) {
    const b = design.blocks.find((x) => x.id === id);
    if (b?.style.free) onFreeChange(id, { ...b.style.free, x: b.style.free.x + dx, y: b.style.free.y + dy });
  }

  function moveTo(id: string, to: number) {
    update((d) => {
      const from = d.blocks.findIndex((b) => b.id === id);
      if (from < 0) return d;
      const target = Math.max(0, Math.min(d.blocks.length - 1, from < to ? to - 1 : to));
      if (target === from) return d;
      const blocks = [...d.blocks];
      const [b] = blocks.splice(from, 1);
      blocks.splice(target, 0, b);
      return { ...d, blocks };
    });
  }
  function moveBlock(id: string, by: -1 | 1) {
    const i = design.blocks.findIndex((b) => b.id === id);
    if (i < 0) return;
    moveTo(id, by < 0 ? i - 1 : i + 2);
  }
  function duplicateBlock(id: string) {
    if (design.blocks.length >= MAX_BLOCKS) return setMessage({ kind: "error", text: `A page can have up to ${MAX_BLOCKS} blocks.` });
    const original = design.blocks.find((b) => b.id === id);
    if (!original) return;
    const copy = { ...structuredClone(original), id: newBlockId() };
    update((d) => {
      const i = d.blocks.findIndex((b) => b.id === id);
      const blocks = [...d.blocks];
      blocks.splice(i + 1, 0, copy);
      return { ...d, blocks };
    });
    setSelected(copy.id);
  }
  function removeBlock(id: string) {
    const i = design.blocks.findIndex((b) => b.id === id);
    update((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== id) }));
    setSelected(design.blocks[i + 1]?.id ?? design.blocks[i - 1]?.id ?? null);
  }
  function toggleHidden(id: string) {
    const b = design.blocks.find((x) => x.id === id);
    if (b) setBlock(id, { hidden: !b.hidden });
  }
  function replaceDesign(next: PageDesign) {
    update(() => next);
    setSelected(next.blocks[0]?.id ?? null);
    setTab("blocks");
  }

  function run(action: () => Promise<{ error: string } | { ok: true; design?: PageDesign; status?: Status }>, done: string) {
    setMessage(null);
    startTransition(async () => {
      const res = await action();
      if ("error" in res) return setMessage({ kind: "error", text: res.error });
      if (res.design) {
        dispatch({ t: "load", design: res.design });
        setSaved(JSON.stringify(res.design));
      }
      if (res.status) setStatus(res.status);
      setMessage({ kind: "ok", text: done });
      router.refresh();
    });
  }
  const save = () => run(() => saveMagazinePage(design), "Saved.");

  // ---- Keyboard shortcuts ----
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // Typing on the page has the browser's own undo; everywhere else Undo is the studio's.
      if (mod && key === "z" && !(e.target instanceof HTMLElement && e.target.isContentEditable)) {
        e.preventDefault();
        dispatch({ t: e.shiftKey ? "redo" : "undo" });
      } else if (mod && key === "y") {
        e.preventDefault();
        dispatch({ t: "redo" });
      } else if (mod && key === "s") {
        e.preventDefault();
        if (canSave && !isPending) save();
      } else if (!isTyping(e.target) && selected && !preview) {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          removeBlock(selected);
        } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          moveBlock(selected, e.key === "ArrowUp" ? -1 : 1);
        } else if (!e.altKey && e.key.startsWith("Arrow") && design.blocks.find((b) => b.id === selected)?.style.free) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          nudge(selected, e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0, e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
        } else if (mod && key === "d") {
          e.preventDefault();
          duplicateBlock(selected);
        } else if (e.key === "Escape") {
          setSelected(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const selectedBlock = design.blocks.find((b) => b.id === selected) ?? null;
  const selectedIndex = selectedBlock ? design.blocks.indexOf(selectedBlock) : -1;

  return (
    <>
      <ViewHeader
        title="Magazine Page Studio"
        subtitle={`Your own page in the ${page.label} MYHitch Lens Business magazine. Design it any way you like; MYHitch approves it before the issue is released.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-full px-3 py-1 text-[11.5px] font-bold", STATUS[status].tone)}>{STATUS[status].label}</span>
            {editable && (
              <>
                <Button variant="secondary" size="sm" disabled={isPending || !canSave} onClick={save} title="Ctrl+S">
                  {canSave ? "Save draft" : "Saved"}
                </Button>
                {status === "submitted" && !dirty ? (
                  <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(() => withdrawMagazinePage(), "Taken back to draft.")}>
                    Take back to draft
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    disabled={isPending || problems.length > 0 || (status === "approved" && !dirty)}
                    title={problems.join(" ")}
                    onClick={() => run(() => sendMagazinePage(design), "Sent to MYHitch for review.")}
                  >
                    {isPending ? "Please wait…" : "Send to MYHitch"}
                  </Button>
                )}
              </>
            )}
          </div>
        }
      />

      {offerRestore && backup && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span className="flex-1">
            This browser kept changes you hadn&apos;t saved ({new Date(backup.at).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}).
          </span>
          <Button
            size="sm"
            onClick={() => {
              setBackupHandled(true);
              update(() => backup.design);
              setSelected(backup.design.blocks[0]?.id ?? null);
            }}
          >
            Restore them
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setBackupHandled(true);
              try {
                window.localStorage.removeItem(backupKey);
              } catch {}
            }}
          >
            Discard
          </Button>
        </div>
      )}
      {!editable && (
        <div className="mb-4 rounded-lg border border-line bg-bg-secondary px-4 py-3 text-[13px] text-text-muted">
          You can see your company&apos;s page here. Only the owner and editors can change it.
        </div>
      )}
      {status === "changes_requested" && page.reviewNote && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
          <span className="font-semibold">MYHitch asked for changes:</span> {page.reviewNote}
        </div>
      )}
      {message && <div className={cn("mb-4 rounded-lg px-4 py-3 text-[13px]", message.kind === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}>{message.text}</div>}

      <div className={cn("grid gap-6", editable ? "grid-cols-[minmax(0,400px)_minmax(0,1fr)] max-[1100px]:grid-cols-1" : "grid-cols-1")}>
        {editable && (
          <div className={cn(dashCard, "flex flex-col gap-4 self-start p-4 max-[480px]:p-4 min-[1101px]:sticky min-[1101px]:top-4 min-[1101px]:max-h-[calc(100vh-2rem)] min-[1101px]:overflow-y-auto")}>
            <div className="flex gap-1 rounded-lg bg-bg-tertiary p-1 text-[12.5px] font-semibold">
              {(
                [
                  ["blocks", "Blocks"],
                  ["style", "Page style"],
                  ["templates", "Templates"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={cn("flex-1 cursor-pointer rounded-md px-3 py-1.5", tab === key ? "bg-bg-secondary text-text-main shadow-sm" : "text-text-muted hover:text-text-main")}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "blocks" && (
              <>
                <div>
                  <button
                    type="button"
                    onClick={() => setShowAdd((v) => !v)}
                    className="w-full cursor-pointer rounded-md border border-dashed border-primary bg-primary-glow px-3 py-2 text-[13px] font-semibold text-primary"
                  >
                    {showAdd ? "Close" : "+ Add a block"}
                  </button>
                  {showAdd && (
                    <div className="mt-2 flex flex-col gap-2.5">
                      <div className="rounded-md bg-primary-glow p-2">
                        <p className="mb-1 text-[10.5px] font-bold tracking-wider text-primary uppercase">Place anywhere · drag it on the page</p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {FREE_TYPES.map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => addFree(t)}
                              className="cursor-pointer rounded-md border border-primary/40 bg-bg-primary px-2 py-1.5 text-[11.5px] font-semibold text-text-main hover:border-primary hover:text-primary"
                            >
                              ✥ {t === "text" ? "Text box" : t === "image" ? "Picture" : BLOCK_LABELS[t]}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-[10.5px] font-bold tracking-wider text-text-muted uppercase">Or add in the columns (stacks neatly)</p>
                      {BLOCK_GROUPS.map((g) => (
                        <div key={g.label}>
                          <p className="mb-1 text-[10.5px] font-bold tracking-wider text-text-muted uppercase">{g.label}</p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {g.types.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => addBlock(t)}
                                className="cursor-pointer rounded-md border border-line bg-bg-primary px-2 py-1.5 text-[11.5px] font-semibold text-text-main hover:border-primary hover:text-primary"
                              >
                                {BLOCK_LABELS[t]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      <p className="text-[11px] text-text-muted">Column blocks go under the selected one. Any block can be switched to free placement in “Layout & box”.</p>
                    </div>
                  )}
                </div>

                <div>
                  <p className={formLabel}>
                    On the page ({design.blocks.length}/{MAX_BLOCKS}) <span className="font-normal text-text-muted">· drag to reorder</span>
                  </p>
                  <ol className="flex flex-col gap-1" onDragLeave={(e) => e.currentTarget === e.target && setDrag((d) => (d ? { ...d, over: null } : d))}>
                    {design.blocks.map((b, i) => (
                      <li
                        key={b.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", b.id);
                          setDrag({ id: b.id, over: null });
                        }}
                        onDragOver={(e) => {
                          if (!drag) return;
                          e.preventDefault();
                          const r = e.currentTarget.getBoundingClientRect();
                          const over = e.clientY < r.top + r.height / 2 ? i : i + 1;
                          if (drag.over !== over) setDrag({ ...drag, over });
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (drag && drag.over !== null) moveTo(drag.id, drag.over);
                          setDrag(null);
                        }}
                        onDragEnd={() => setDrag(null)}
                        onClick={() => setSelected(b.id)}
                        className={cn(
                          "relative flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-[12.5px]",
                          b.id === selected ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                          drag?.id === b.id && "opacity-40",
                          b.hidden && "opacity-60",
                        )}
                      >
                        {drag && drag.over === i && <span className="absolute -top-[3px] right-0 left-0 h-[2px] rounded bg-primary" />}
                        {drag && drag.over === i + 1 && i === design.blocks.length - 1 && <span className="absolute right-0 -bottom-[3px] left-0 h-[2px] rounded bg-primary" />}
                        <span className="cursor-grab text-text-muted select-none" title="Drag to move">
                          ⠿
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          <span className={cn("font-semibold text-text-main", b.hidden && "line-through")}>{BLOCK_LABELS[b.type]}</span>
                          {b.style.free && <span className="ml-1 rounded bg-primary-glow px-1 text-[10.5px] font-semibold text-primary">✥ free</span>}
                          {!b.style.free && b.style.width !== "full" && <span className="ml-1 rounded bg-bg-tertiary px-1 text-[10.5px] text-text-muted">{WIDTH_OPTIONS.find(([w]) => w === b.style.width)?.[1]}</span>}
                          <span className="text-text-muted"> {blockSummary(b)}</span>
                        </span>
                        <IconBtn label={b.hidden ? "Show on the page" : "Hide from the page"} active={b.hidden} onClick={() => toggleHidden(b.id)}>
                          {b.hidden ? "◌" : "●"}
                        </IconBtn>
                        <IconBtn label="Duplicate" onClick={() => duplicateBlock(b.id)}>
                          ⧉
                        </IconBtn>
                        <IconBtn label="Delete" onClick={() => removeBlock(b.id)}>
                          ✕
                        </IconBtn>
                      </li>
                    ))}
                    {!design.blocks.length && <li className="text-[12.5px] text-text-muted">No blocks yet. Add one above, or pick a template.</li>}
                  </ol>
                </div>

                {selectedBlock && (
                  <div className="border-t border-line pt-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <p className={cn(dashHeading, "mb-0")}>{BLOCK_LABELS[selectedBlock.type]}</p>
                      <div className="flex gap-1 rounded-lg bg-bg-tertiary p-0.5 text-[11.5px] font-semibold">
                        {(
                          [
                            ["content", "Content"],
                            ["box", "Layout & box"],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setBlockTab(key)}
                            className={cn("cursor-pointer rounded-md px-2.5 py-1", blockTab === key ? "bg-bg-secondary text-text-main shadow-sm" : "text-text-muted hover:text-text-main")}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {blockTab === "content" ? (
                      <BlockEditor key={selectedBlock.id} block={selectedBlock} onChange={(patch) => setBlock(selectedBlock.id, patch, `${selectedBlock.id}:${Object.keys(patch).join(",")}`)} />
                    ) : (
                      <BoxEditor
                        style={selectedBlock.style}
                        theme={design.theme}
                        onChange={(style) => setBlock(selectedBlock.id, { style }, `${selectedBlock.id}:box`)}
                        onPlace={(free) => setPlacement(selectedBlock, free)}
                        onFront={() => toFront(selectedBlock.id)}
                        onBack={() => toBack(selectedBlock.id)}
                      />
                    )}
                  </div>
                )}
              </>
            )}

            {tab === "style" && <StyleEditor theme={design.theme} onChange={(patch) => update((d) => ({ ...d, theme: { ...d.theme, ...patch } }), `theme:${Object.keys(patch).join(",")}`)} />}

            {tab === "templates" && <TemplatePicker orgName={access.orgName} lastDesign={lastDesign} lastLabel={history[0]?.label ?? null} onPick={replaceDesign} />}
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-3">
          {editable && (
            <div className={cn("mx-auto flex w-full flex-wrap items-center gap-2", zoom === "fit" ? "max-w-[620px]" : "max-w-[880px]")}>
              <div className="flex gap-1">
                <Button variant="secondary" size="sm" disabled={!hist.past.length} onClick={() => dispatch({ t: "undo" })} title="Undo (Ctrl+Z)">
                  ↶ Undo
                </Button>
                <Button variant="secondary" size="sm" disabled={!hist.future.length} onClick={() => dispatch({ t: "redo" })} title="Redo (Ctrl+Shift+Z)">
                  ↷ Redo
                </Button>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <Choice
                  value={zoom}
                  options={[
                    ["fit", "Fit"],
                    ["large", "Large"],
                  ]}
                  onChange={setZoom}
                />
                <Button variant={preview ? "primary" : "secondary"} size="sm" onClick={() => setPreview((v) => !v)}>
                  {preview ? "Back to editing" : "Preview as a reader"}
                </Button>
              </div>
            </div>
          )}

          {editing && selectedBlock && (
            <div className={cn("mx-auto flex w-full flex-wrap items-center gap-2 rounded-lg border border-line bg-bg-secondary px-3 py-2 text-[12.5px]", zoom === "fit" ? "max-w-[620px]" : "max-w-[880px]")}>
              <span className="font-semibold text-text-main">{BLOCK_LABELS[selectedBlock.type]}</span>
              {selectedBlock.hidden && <span className="rounded bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">Hidden</span>}
              <div className="flex items-center">
                <IconBtn label="Move up (Alt+↑)" disabled={selectedIndex === 0} onClick={() => moveBlock(selectedBlock.id, -1)}>
                  ↑
                </IconBtn>
                <IconBtn label="Move down (Alt+↓)" disabled={selectedIndex === design.blocks.length - 1} onClick={() => moveBlock(selectedBlock.id, 1)}>
                  ↓
                </IconBtn>
                <IconBtn label="Duplicate (Ctrl+D)" onClick={() => duplicateBlock(selectedBlock.id)}>
                  ⧉
                </IconBtn>
                <IconBtn label={selectedBlock.hidden ? "Show on the page" : "Hide from the page"} active={selectedBlock.hidden} onClick={() => toggleHidden(selectedBlock.id)}>
                  {selectedBlock.hidden ? "◌" : "●"}
                </IconBtn>
                <IconBtn label="Delete (Del)" onClick={() => removeBlock(selectedBlock.id)}>
                  ✕
                </IconBtn>
              </div>
              {selectedBlock.style.free ? (
                <div className="ml-auto flex items-center gap-1.5">
                  <Button variant="secondary" size="sm" onClick={() => toFront(selectedBlock.id)}>
                    Bring to front
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => toBack(selectedBlock.id)}>
                    Send to back
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setPlacement(selectedBlock, false)} title="Put it back in the column flow">
                    Snap into columns
                  </Button>
                </div>
              ) : (
                <div className="ml-auto flex items-center gap-1.5">
                  <Button variant="secondary" size="sm" onClick={() => setPlacement(selectedBlock, true)} title="Drag it anywhere on the page">
                    ✥ Place freely
                  </Button>
                  <span className="text-[11px] text-text-muted uppercase">Width</span>
                  <Choice value={selectedBlock.style.width} options={WIDTH_OPTIONS} onChange={(width) => setBlock(selectedBlock.id, { style: { ...selectedBlock.style, width } })} />
                </div>
              )}
            </div>
          )}

          <div className={cn("mx-auto w-full", zoom === "fit" ? "max-w-[620px]" : "max-w-[880px]")}>
            <div className="overflow-hidden rounded-md shadow-[0_12px_40px_-12px_rgba(15,23,42,0.35)] ring-1 ring-black/5">
              <BusinessPageCanvas
                design={design}
                orgName={access.orgName}
                editing={editing}
                selectedId={editing ? selected : null}
                onSelect={(id) => {
                  setSelected(id);
                  setTab("blocks");
                }}
                onInlineEdit={onInlineEdit}
                onFreeChange={onFreeChange}
                onOverflow={setOverflow}
              />
            </div>
          </div>
          <div className={cn("mx-auto flex w-full flex-col gap-2 text-[12.5px]", zoom === "fit" ? "max-w-[620px]" : "max-w-[880px]")}>
            {overflow && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-800">
                Your content runs past the bottom of the page and will be cut off. Remove or hide a block, shorten the text, use smaller images or put blocks side by side.
              </p>
            )}
            {editable && problems.length > 0 && (
              <ul className="list-disc rounded-md bg-bg-tertiary py-2 pr-3 pl-7 text-text-muted">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <p className="text-text-muted">{STATUS[status].help}</p>
            {editing && (
              <p className="text-[11.5px] text-text-muted">
                Click a block to select it, then type on the page to change its words. Drag free blocks (✥) anywhere; pull the corner to resize. Shortcuts: Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+S save · Ctrl+D duplicate · arrows nudge a free block (Shift: 10px) · Alt+↑/↓ move in the list · Delete remove.
              </p>
            )}
            {history.length > 0 && (
              <div className={cn(dashCard, "mt-2 p-4 max-[480px]:p-4")}>
                <p className={dashHeading}>Your earlier pages</p>
                <ul className="flex flex-col gap-1.5">
                  {history.map((h) => (
                    <li key={h.month} className="flex items-center justify-between gap-3">
                      <span className="text-text-main">{h.label}</span>
                      {h.released && h.status === "approved" ? (
                        <Link href={`/issues/business/${h.month}`} className="font-semibold text-primary hover:underline">
                          Read the issue
                        </Link>
                      ) : (
                        <span className="text-text-muted">{h.released ? "Not in the issue" : STATUS[h.status].label}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function blockSummary(b: Block): string {
  const s =
    b.type === "heading" || b.type === "text" || b.type === "quote" || b.type === "label"
      ? b.text
      : b.type === "imageText" || b.type === "hero" || b.type === "callout"
        ? b.heading
        : b.type === "button"
          ? b.label
          : b.type === "video"
            ? b.title
            : b.type === "list"
              ? b.items.join(", ")
              : b.type === "cards" || b.type === "team" || b.type === "timeline" || b.type === "stats"
                ? `${b.items.length} item${b.items.length === 1 ? "" : "s"}`
                : b.type === "gallery" || b.type === "logos"
                  ? `${b.urls.length} image${b.urls.length === 1 ? "" : "s"}`
                  : "";
  return s ? `· ${s.replace(/\*+|\[|\]\([^)]*\)/g, "").slice(0, 40)}` : "";
}
