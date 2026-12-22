"use client";

import { useState, useTransition, type RefObject } from "react";

import { Button } from "@/components/ui/Button";
import { formControlSm } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

import { aiImageText, aiRewrite } from "./aiActions";

/**
 * "✨ AI" on a text box in the studio: rewrite the words (or just the selected part) to be clearer, shorter, longer,
 * simpler or in another tone, or follow the person's own instruction. The result is shown first; "Use it" puts it
 * in the box, through the studio's undo history like typing.
 */

const OPTIONS = [
  ["improve", "Improve"],
  ["shorten", "Shorter"],
  ["expand", "Longer"],
  ["simplify", "Simpler"],
  ["professional", "Professional"],
  ["friendly", "Friendly"],
  ["formal", "Formal"],
  ["casual", "Casual"],
] as const;

export function AiRewrite({
  value,
  onChange,
  max,
  textRef,
  side = "left",
}: {
  value: string;
  onChange: (v: string) => void;
  max: number;
  textRef?: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  /**
   * Where the panel opens, so it stays inside the studio's side panel: under the button's left or right edge, or
   * ("row") across the whole row the button sits in, which must then be position: relative.
   */
  side?: "left" | "right" | "row";
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The part being rewritten: the selection when the menu opened, or all of it.
  const [target, setTarget] = useState({ a: 0, b: 0, text: "", partial: false });

  function openMenu() {
    const el = textRef?.current;
    const a = el?.selectionStart ?? 0;
    const b = el?.selectionEnd ?? 0;
    const picked = value.slice(a, b);
    const partial = b > a && picked.trim().split(/\s+/).length >= 3;
    setTarget(partial ? { a, b, text: picked, partial } : { a: 0, b: value.length, text: value, partial });
    setResult(null);
    setError(null);
    setOpen((o) => !o);
  }

  function run(action: string) {
    setError(null);
    setResult(null);
    start(async () => {
      const res = await aiRewrite(target.text, action, action === "custom" ? custom : undefined);
      if ("error" in res) setError(res.error);
      else setResult(res.text);
    });
  }
  function use() {
    if (result === null) return;
    const { a, b, text, partial } = target;
    // The box may have changed while the AI worked: only replace the part if it is still there.
    const next = value.slice(a, b) === text ? value.slice(0, a) + result + value.slice(b) : partial ? value : result;
    onChange(next.slice(0, max));
    setOpen(false);
    setResult(null);
  }

  return (
    <span className={cn("inline-flex", side !== "row" && "relative")}>
      <button
        type="button"
        onClick={openMenu}
        aria-expanded={open}
        title="Rewrite with AI (select words to rewrite just those)"
        className={cn(
          "flex h-7 cursor-pointer items-center gap-1 rounded border px-2 text-[12px] font-semibold",
          open ? "border-primary bg-primary text-text-inverse" : "border-primary/50 bg-bg-primary text-primary hover:border-primary",
        )}
      >
        ✨ AI
      </button>
      {open && (
        // The studio's fields sit inside <label>s: without preventDefault a click on the panel would also "click" the
        // label's first control (the Bold button).
        <div
          className={cn(
            "absolute top-8 z-30 flex flex-col gap-2 rounded-lg border border-line bg-bg-primary p-3 shadow-lg",
            side === "row" ? "inset-x-0" : cn("w-[290px]", side === "left" ? "left-0" : "right-0"),
          )}
          onClick={(e) => e.preventDefault()}
        >
          <p className="text-[11.5px] text-text-muted">{target.partial ? "Rewrite the words you selected:" : "Rewrite this text:"}</p>
          <div className="flex flex-wrap gap-1">
            {OPTIONS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={pending}
                onClick={() => run(key)}
                className="cursor-pointer rounded border border-line px-2 py-1 text-[12px] text-text-main hover:border-primary hover:text-primary disabled:opacity-50"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            <input
              className={cn(formControlSm, "flex-1")}
              value={custom}
              maxLength={200}
              placeholder="Or say what to change…"
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && custom.trim()) {
                  e.preventDefault();
                  run("custom");
                }
              }}
            />
            <Button size="sm" disabled={pending || custom.trim().length < 3} onClick={() => run("custom")}>
              Go
            </Button>
          </div>
          {pending && <p className="text-[12px] text-text-muted">Rewriting…</p>}
          {error && <p className="text-[12px] font-medium text-danger">{error}</p>}
          {result !== null && (
            <>
              <p className="max-h-40 overflow-y-auto rounded-md bg-bg-secondary p-2 text-[12.5px] whitespace-pre-line text-text-main">{result}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={use}>
                  Use it
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setResult(null)}>
                  Discard
                </Button>
              </div>
            </>
          )}
          <button type="button" className="self-end cursor-pointer text-[11.5px] text-text-muted hover:text-text-main" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </span>
  );
}

/** "✨ Describe with AI": a description for screen readers (and a caption) from the uploaded image itself. */
export function AiImageText({ url, onResult }: { url: string | null; onResult: (r: { alt: string; caption: string }) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!url) return null;
  return (
    <span className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const res = await aiImageText(url);
            if ("error" in res) setError(res.error);
            else onResult(res.result);
          });
        }}
        className="self-start cursor-pointer text-[12px] font-semibold text-primary hover:underline disabled:opacity-50"
      >
        {pending ? "Looking at the image…" : "✨ Describe it with AI"}
      </button>
      {error && <span className="text-[11.5px] text-danger">{error}</span>}
    </span>
  );
}
