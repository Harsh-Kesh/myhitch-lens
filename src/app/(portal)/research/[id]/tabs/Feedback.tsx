"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { STATUS_NAMES } from "@/lib/research/access";
import type { CommentView, PaperView } from "@/lib/research/papers";

import { addCommentAction, deleteCommentAction, requestReviewAction, setCommentStatusAction, setDueDateAction, supervisorDecisionAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, Pill, STATUS_TONE, useAction } from "../../ui";
import type { LocalDoc } from "../Workspace";

/** Supervision, inline comments and suggested edits, and the feedback history. */
export function FeedbackTab({ view, doc, flush }: { view: PaperView; doc: LocalDoc; flush: () => Promise<boolean> }) {
  const [filter, setFilter] = useState<"open" | "all">("open");
  const roots = view.comments.filter((c) => !c.parentId && (filter === "all" || c.status === "open"));
  const replies = (id: string) => view.comments.filter((c) => c.parentId === id);
  const sectionName = (id: string | null) => doc.sections.find((s) => s.id === id)?.heading ?? null;

  return (
    <div className="grid gap-5">
      <SupervisionPanel view={view} flush={flush} />
      {view.abilities.includes("comment") && <NewComment view={view} doc={doc} />}
      <Panel
        title="Comments and suggested edits"
        actions={
          <div className="flex gap-1">
            {(["open", "all"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={cn("rounded-lg px-3 py-1 text-[12.5px] font-semibold", filter === f ? "bg-primary-glow text-primary" : "text-text-muted hover:bg-bg-tertiary")}>
                {f === "open" ? "Open" : "Full history"}
              </button>
            ))}
          </div>
        }
      >
        {roots.length === 0 ? (
          <Muted>{filter === "open" ? "No open comments." : "No feedback yet."}</Muted>
        ) : (
          <ul className="grid gap-3">
            {roots.map((c) => (
              <CommentThread key={c.id} c={c} replies={replies(c.id)} view={view} section={sectionName(c.sectionId)} flush={flush} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function SupervisionPanel({ view, flush }: { view: PaperView; flush: () => Promise<boolean> }) {
  const supervisors = view.members.filter((m) => m.role !== "coauthor");
  const act = useAction();
  const [note, setNote] = useState("");
  const [due, setDue] = useState(view.dueAt?.slice(0, 10) ?? "");
  const isOwner = view.abilities.includes("publish");
  const supervises = view.abilities.includes("supervise");

  return (
    <Panel title="Supervision" actions={<Pill tone={STATUS_TONE[view.status] ?? "muted"}>{STATUS_NAMES[view.status]}</Pill>}>
      {supervisors.length === 0 ? (
        <Muted>No supervisor yet. {isOwner ? "Add one in the People tab; they'll see your paper, the same health report, and can comment and approve it." : ""}</Muted>
      ) : (
        <p className="text-[13px] text-text-main">
          {supervisors.map((s) => `${s.name} (${s.role === "supervisor" ? "supervisor" : "co-supervisor"})`).join(", ")}
          {view.dueAt ? ` · due ${fmtDate(view.dueAt)}` : ""}
        </p>
      )}
      {isOwner && supervisors.length > 0 && (view.status === "draft" || view.status === "approved") && (
        <div className="mt-3">
          <Button
            disabled={act.pending}
            onClick={async () => {
              await flush();
              void act.run(() => requestReviewAction(view.id), { done: "Sent to your supervisor. A version was saved." });
            }}
          >
            {view.status === "approved" ? "Send the revised paper for review" : "Send to supervisor for review"}
          </Button>
          {!view.aiDeclaredAt && <p className="mt-1 text-[12px] text-text-muted">Complete the AI use declaration first.</p>}
        </div>
      )}
      {supervises && (
        <div className="mt-4 grid gap-3 rounded-lg border border-line/70 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className={formLabel} htmlFor="due">
                Due date
              </label>
              <input id="due" type="date" className={cn(formControl, "py-1.5")} value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => void act.run(() => setDueDateAction(view.id, due || null), { done: due ? "Due date set; the author is reminded three days before." : "Due date cleared." })}>
              Save due date
            </Button>
          </div>
          {view.status === "in_review" && (
            <div>
              <label className={formLabel} htmlFor="decision-note">
                Your decision
              </label>
              <textarea id="decision-note" className={cn(formControl, "min-h-[80px]")} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Overall feedback (required when returning the paper)" />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={act.pending} onClick={() => void act.run(() => supervisorDecisionAction(view.id, "approve", note), { done: "Approved. The author can now publish it.", onOk: () => setNote("") })}>
                  Approve
                </Button>
                <Button size="sm" variant="secondary" disabled={act.pending || !note.trim()} onClick={() => void act.run(() => supervisorDecisionAction(view.id, "return", note), { done: "Returned to the author.", onOk: () => setNote("") })}>
                  Return for changes
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}

function NewComment({ view, doc }: { view: PaperView; doc: LocalDoc }) {
  const [sectionId, setSectionId] = useState(doc.sections[0]?.id ?? "");
  const [quote, setQuote] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [body, setBody] = useState("");
  const [suggest, setSuggest] = useState(false);
  const act = useAction();
  return (
    <Panel title="Add a comment">
      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <div>
          <label className={formLabel}>Section</label>
          <select className={cn(formControl, "py-1.5")} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">Whole paper</option>
            {doc.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.heading}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-end gap-2 pb-2 text-[13px] text-text-main">
          <input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} /> Suggest an edit (the author can accept it into the text)
        </label>
      </div>
      <label className={cn(formLabel, "mt-3")}>{suggest ? "Text to replace (copy it exactly)" : "Quote the passage (optional)"}</label>
      <textarea className={cn(formControl, "min-h-[60px]")} value={quote} maxLength={2000} onChange={(e) => setQuote(e.target.value)} />
      {suggest && (
        <>
          <label className={cn(formLabel, "mt-3")}>Replace with</label>
          <textarea className={cn(formControl, "min-h-[60px]")} value={suggestion} maxLength={4000} onChange={(e) => setSuggestion(e.target.value)} />
        </>
      )}
      <label className={cn(formLabel, "mt-3")}>Comment</label>
      <textarea className={cn(formControl, "min-h-[70px]")} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
      <Button
        className="mt-3"
        disabled={act.pending || (!body.trim() && !(suggest && suggestion.trim()))}
        onClick={() =>
          void act.run(() => addCommentAction(view.id, { sectionId: sectionId || null, quote, suggestion: suggest ? suggestion : "", body }), {
            done: "Comment added.",
            onOk: () => {
              setQuote("");
              setSuggestion("");
              setBody("");
            },
          })
        }
      >
        Post
      </Button>
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}

function CommentThread({ c, replies, view, section, flush }: { c: CommentView; replies: CommentView[]; view: PaperView; section: string | null; flush: () => Promise<boolean> }) {
  const act = useAction();
  const [reply, setReply] = useState("");
  const canEdit = view.abilities.includes("edit");
  const mine = c.authorId === view.me;
  const status = (s: "resolved" | "accepted" | "declined" | "open") =>
    void (async () => {
      if (s === "accepted") await flush();
      const r = await act.run(() => setCommentStatusAction(view.id, c.id, s), { refresh: s !== "accepted" });
      // Accepting changes the text on the server: reload so the editor shows it.
      if (r?.ok && s === "accepted") window.location.reload();
    })();

  return (
    <li className={cn("rounded-lg border p-3", c.status === "open" ? "border-line" : "border-line/50 opacity-80")}>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-text-muted">
        <span className="font-semibold text-text-main">{c.authorName}</span>
        <span>{fmtDate(c.createdAt, true)}</span>
        {section && <Pill tone="muted">{section}</Pill>}
        {c.status !== "open" && <Pill tone={c.status === "accepted" ? "good" : c.status === "declined" ? "bad" : "info"}>{c.status === "accepted" ? "Accepted" : c.status === "declined" ? "Declined" : "Resolved"}</Pill>}
      </div>
      {c.quote && <blockquote className="mt-2 border-l-2 border-line pl-3 text-[13px] text-text-muted italic">{c.quote}</blockquote>}
      {c.suggestion && (
        <p className="mt-1 text-[13px]">
          <span className="font-semibold text-success">Suggested:</span> {c.suggestion}
        </p>
      )}
      <p className="mt-1.5 text-[13.5px] whitespace-pre-wrap text-text-main">{c.body}</p>
      {replies.map((r) => (
        <div key={r.id} className="mt-2 ml-4 border-l-2 border-line/60 pl-3">
          <p className="text-[12px] text-text-muted">
            <span className="font-semibold text-text-main">{r.authorName}</span> · {fmtDate(r.createdAt, true)}
          </p>
          <p className="text-[13px] whitespace-pre-wrap text-text-main">{r.body}</p>
        </div>
      ))}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {c.status === "open" && c.suggestion && canEdit && (
          <>
            <Button size="sm" disabled={act.pending} onClick={() => status("accepted")}>
              Accept edit
            </Button>
            <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => status("declined")}>
              Decline
            </Button>
          </>
        )}
        {c.status === "open" ? (
          <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => status("resolved")}>
            Resolve
          </Button>
        ) : (
          <Button size="sm" variant="secondary" disabled={act.pending} onClick={() => status("open")}>
            Reopen
          </Button>
        )}
        {mine && (
          <button type="button" className="ml-1 text-[12px] font-semibold text-danger" disabled={act.pending} onClick={() => window.confirm("Delete this comment and its replies?") && void act.run(() => deleteCommentAction(view.id, c.id))}>
            Delete
          </button>
        )}
      </div>
      {c.status === "open" && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run(() => addCommentAction(view.id, { parentId: c.id, body: reply }), { onOk: () => setReply("") });
          }}
        >
          <input className={cn(formControl, "py-1.5")} value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} placeholder="Reply…" />
          <Button size="sm" type="submit" disabled={act.pending || !reply.trim()}>
            Reply
          </Button>
        </form>
      )}
      <Alert error={act.error} />
    </li>
  );
}
