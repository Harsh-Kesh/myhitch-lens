"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { PaperView } from "@/lib/research/papers";

import { saveAiStatementAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, useAction } from "../../ui";

const STARTERS = [
  "I did not use AI tools in researching or writing this paper.",
  "I used the Research Studio assistant to refine my research question and to suggest search terms. I found, read and selected all sources myself, and all writing is my own.",
  "I used AI tone suggestions on some paragraphs and accepted a few wording changes. The ideas, analysis and structure are my own.",
];

/**
 * The AI use declaration, attached to every paper: the Studio's own log of AI tools used on it, plus the author's
 * statement. Required before supervisor review and publishing.
 */
export function IntegrityTab({ view }: { view: PaperView }) {
  const canEdit = view.abilities.includes("publish");
  const [text, setText] = useState(view.aiStatement ?? "");
  const act = useAction();

  return (
    <div className="grid gap-5">
      <Panel title="How the Research Studio handles AI">
        <ul className="list-disc pl-5 text-[13px] leading-relaxed text-text-main">
          <li>The assistant coaches; it never writes your paper. It refines questions, explains methods, summarises sources for your notes and suggests wording on passages you wrote.</li>
          <li>Sources come only from real scholarly indexes; the AI never invents references.</li>
          <li>Every AI use on this paper is logged below and printed in its declaration, which your supervisor and readers see.</li>
          <li>You and your supervisor see the same health report. The AI-text signal starts a conversation; it is never proof.</li>
        </ul>
      </Panel>

      <Panel title="AI tools used on this paper">
        {view.aiUses.length === 0 ? (
          <Muted>No Research Studio AI tools have been used on this paper.</Muted>
        ) : (
          <ul className="divide-y divide-line/60">
            {view.aiUses.map((u) => (
              <li key={u.feature} className="flex flex-wrap gap-3 py-2 text-[13px]">
                <span className="flex-1 text-text-main">{u.name}</span>
                <span className="text-text-muted">
                  {u.count} use{u.count === 1 ? "" : "s"}
                </span>
                <span className="text-text-muted">last {fmtDate(u.last)}</span>
              </li>
            ))}
          </ul>
        )}
        <Muted className="mt-2">AI tools used outside the Studio (chatbots, translators, grammar tools) belong in your statement too.</Muted>
      </Panel>

      <Panel title="Your statement">
        {view.aiDeclaredAt && <p className="mb-2 text-[12.5px] text-success">Declared {fmtDate(view.aiDeclaredAt, true)}. You can update it until the paper is published.</p>}
        {canEdit ? (
          <>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {STARTERS.map((s) => (
                <button key={s} type="button" onClick={() => setText(s)} className="rounded-full border border-line px-2.5 py-1 text-left text-[11.5px] text-text-muted hover:border-primary hover:text-primary">
                  {s.slice(0, 48)}…
                </button>
              ))}
            </div>
            <textarea className={cn(formControl, "min-h-[110px]")} value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} placeholder="Say which AI tools you used, for what, and what remained your own work." />
            <Button className="mt-2" disabled={act.pending || text.trim().length < 20} onClick={() => void act.run(() => saveAiStatementAction(view.id, text), { done: "Declaration saved." })}>
              Save declaration
            </Button>
          </>
        ) : (
          <p className="text-[13.5px] whitespace-pre-wrap text-text-main">{view.aiStatement ?? "The author hasn't made a declaration yet."}</p>
        )}
        <Alert error={act.error} notice={act.notice} />
      </Panel>
    </div>
  );
}
