"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { SendIcon } from "@/components/ui/icons";
import { LocalTime } from "@/components/ui/LocalTime";
import { cn } from "@/lib/cn";
import { MAX_MESSAGE_CHARS } from "@/lib/research/supervisionRules";

import { endSupervisionAction } from "../../actions";
import { Alert, useAction } from "../../ui";

export interface ChatMessage {
  id: string;
  mine: boolean;
  authorName: string;
  body: string;
  createdAt: string;
}

/** How often the chat asks for new messages: often while you look at it, rarely in a background tab. */
const POLL_VISIBLE_MS = 3000;
const POLL_HIDDEN_MS = 15000;

/**
 * The live supervision chat. New messages arrive by polling /api/research/supervision/[id]/messages; sending posts to
 * the same route. Read-only once the supervision ends (or before the lecturer accepts).
 */
export function ChatClient({
  requestId,
  initial,
  initialOpen,
  initialStatus,
  otherName,
  request,
}: {
  requestId: string;
  initial: ChatMessage[];
  initialOpen: boolean;
  initialStatus: string;
  otherName: string;
  /** The student's request, shown at the top of the chat. */
  request: { from: string; topic: string; message: string; createdAt: string; paper: { id: string; title: string } | null };
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [open, setOpen] = useState(initialOpen);
  const [status, setStatus] = useState(initialStatus);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const end = useAction();

  const known = useRef(new Set(initial.map((m) => m.id)));
  const cursor = useRef<string | null>(initial.at(-1)?.createdAt ?? null);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  /**
   * Add messages we haven't shown yet. Only messages that came from polling move the poll cursor: a message you just
   * sent may be newer than one the other person sent a moment earlier that the next poll hasn't fetched yet, and
   * moving the cursor past it would skip their message.
   */
  const merge = useCallback((fresh: ChatMessage[], fromPoll: boolean) => {
    if (fromPoll) {
      for (const m of fresh) if (!cursor.current || m.createdAt > cursor.current) cursor.current = m.createdAt;
    }
    const add = fresh.filter((m) => !known.current.has(m.id));
    if (!add.length) return;
    for (const m of add) known.current.add(m.id);
    setMessages((prev) => [...prev, ...add].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)));
  }, []);

  // Poll for new messages and status changes.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const after = cursor.current ? `?after=${encodeURIComponent(cursor.current)}` : "";
        const res = await fetch(`/api/research/supervision/${requestId}/messages${after}`, { cache: "no-store" });
        if (res.ok) {
          const body = (await res.json()) as { status: string; open: boolean; messages: ChatMessage[] };
          merge(body.messages, true);
          setOpen(body.open);
          setStatus(body.status);
        }
      } catch {
        // offline for a moment: the next tick tries again
      }
      if (!stopped) timer = setTimeout(tick, document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
    };
    timer = setTimeout(tick, POLL_VISIBLE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [requestId, merge]);

  // Keep the newest message in view, unless the reader scrolled up to read older ones.
  useEffect(() => {
    const el = list.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/research/supervision/${requestId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const out = (await res.json().catch(() => ({}))) as { message?: ChatMessage; error?: string };
      if (!res.ok || !out.message) {
        setError(out.error ?? "Your message didn't send. Try again.");
        return;
      }
      atBottom.current = true;
      merge([out.message], false);
      setDraft("");
    } catch {
      setError("Your message didn't send. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter starts a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <section className="flex h-[min(72vh,760px)] min-h-[440px] flex-col overflow-hidden rounded-xl border border-line/60 bg-bg-secondary shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <header className="flex flex-wrap items-center gap-3 border-b border-line/60 px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-heading text-[15px] font-semibold text-text-main">{otherName}</p>
          <p className="truncate text-[12.5px] text-text-muted">
            {request.topic}
            {request.paper && (
              <>
                {" · "}
                <Link href={`/research/${request.paper.id}`} className="font-semibold text-primary">
                  {request.paper.title}
                </Link>
              </>
            )}
          </p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 text-[12px] font-semibold", open ? "text-success" : "text-text-muted")}>
          <span className={cn("size-2 rounded-full", open ? "bg-green-500" : "bg-slate-400")} aria-hidden="true" />
          {open ? "Live" : status === "ended" ? "Ended" : "Not open"}
        </span>
        {open &&
          (confirmEnd ? (
            <span className="flex items-center gap-2">
              <span className="text-[12.5px] text-text-muted">End this supervision?</span>
              <Button size="sm" variant="secondary" disabled={end.pending} onClick={() => void end.run(() => endSupervisionAction(requestId), { onOk: () => setOpen(false) })}>
                Yes, end it
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirmEnd(false)}>
                No
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirmEnd(true)}>
              End supervision
            </Button>
          ))}
      </header>

      <div
        ref={list}
        className="flex-1 overflow-y-auto px-5 py-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        aria-live="polite"
        aria-label={`Chat with ${otherName}`}
      >
        <div className="mx-auto mb-4 max-w-[640px] rounded-lg border border-dashed border-line bg-canvas/60 p-3 text-[13px]">
          <p className="text-[11.5px] font-semibold tracking-wide text-text-muted uppercase">
            Request from {request.from} · <LocalTime iso={request.createdAt} />
          </p>
          <p className="mt-1 whitespace-pre-wrap text-text-main">{request.message}</p>
        </div>
        {messages.length === 0 ? (
          <p className="text-center text-[13px] text-text-muted">{open ? "No messages yet. Say hello." : "No messages."}</p>
        ) : (
          <ul className="grid gap-2.5">
            {messages.map((m) => (
              <li key={m.id} className={cn("flex", m.mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[78%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed", m.mine ? "rounded-br-sm bg-primary text-text-inverse" : "rounded-bl-sm bg-bg-tertiary text-text-main")}>
                  {!m.mine && <p className="mb-0.5 text-[11.5px] font-semibold opacity-80">{m.authorName}</p>}
                  <p className="break-words whitespace-pre-wrap">{m.body}</p>
                  <p className={cn("mt-1 text-[10.5px]", m.mine ? "text-text-inverse/75" : "text-text-muted")}>
                    <LocalTime iso={m.createdAt} />
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="border-t border-line/60 px-5 py-3">
        {open ? (
          <div className="flex items-end gap-2">
            <textarea
              className={cn(formControl, "max-h-40 min-h-[44px] flex-1 resize-y")}
              rows={1}
              value={draft}
              maxLength={MAX_MESSAGE_CHARS}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`Message ${otherName}`}
              aria-label="Message"
            />
            <Button onClick={() => void send()} disabled={sending || !draft.trim()} aria-label="Send message">
              <SendIcon className="size-4" />
              Send
            </Button>
          </div>
        ) : (
          <p className="text-[13px] text-text-muted">
            {status === "ended" ? "This supervision has ended. The chat stays here to read." : status === "pending" ? "The chat opens once the lecturer accepts the request." : "This chat is closed."}
          </p>
        )}
        <Alert error={error ?? end.error} />
      </footer>
    </section>
  );
}
