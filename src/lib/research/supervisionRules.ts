/**
 * Supervision in the Research Studio: a student asks a lecturer of their institution to supervise them, the lecturer
 * accepts or declines, and once accepted the two chat live until either ends it. The rules that need no database,
 * shared by the server and the pages. Client-safe.
 */

export const SUPERVISION_STATUSES = ["pending", "accepted", "declined", "cancelled", "ended"] as const;
export type SupervisionStatus = (typeof SUPERVISION_STATUSES)[number];

export const STATUS_LABELS: Record<SupervisionStatus, string> = {
  pending: "Waiting for the lecturer",
  accepted: "Supervising",
  declined: "Declined",
  cancelled: "Cancelled",
  ended: "Ended",
};

/** Requests a student may have waiting at once. */
export const MAX_PENDING_REQUESTS = 3;
/** Messages one person may send in a minute: stops a stuck key or a script flooding the chat. */
export const MAX_MESSAGES_PER_MINUTE = 20;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_RESEARCH_AREAS = 10;
/** Shortest topic and introduction a supervision request may have. The request form shows these too. */
export const MIN_TOPIC_CHARS = 3;
export const MIN_INTRO_CHARS = 20;

export function isSupervisionStatus(value: unknown): value is SupervisionStatus {
  return typeof value === "string" && (SUPERVISION_STATUSES as readonly string[]).includes(value);
}

/** The chat is open only while the lecturer supervises; before that and after it ends it is read-only. */
export function chatOpen(status: string): boolean {
  return status === "accepted";
}

/** Requests that block a new one to the same lecturer: one waiting or running at a time. */
export function isLive(status: string): boolean {
  return status === "pending" || status === "accepted";
}

export interface RequestInput {
  topic: string;
  message: string;
}

/** Checks what a student writes when they ask for supervision. */
export function parseRequestInput(raw: { topic: unknown; message: unknown }): { ok: true; value: RequestInput } | { ok: false; error: string } {
  const topic = typeof raw.topic === "string" ? raw.topic.replace(/\s+/g, " ").trim().slice(0, 150) : "";
  if (topic.length < MIN_TOPIC_CHARS) return { ok: false, error: "Say what your research is about in a few words." };
  const message = typeof raw.message === "string" ? raw.message.trim().slice(0, 2000) : "";
  if (message.length < MIN_INTRO_CHARS) return { ok: false, error: "Introduce yourself and say why you'd like them as your supervisor (a couple of sentences)." };
  return { ok: true, value: { topic, message } };
}

/** A chat message as it is saved: trimmed, at most MAX_MESSAGE_CHARS; null when there is nothing to send. */
export function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.replace(/\r\n/g, "\n").trim().slice(0, MAX_MESSAGE_CHARS);
  return body ? body : null;
}

/** "qualitative methods, Grant writing, qualitative methods" -> ["qualitative methods", "Grant writing"]. */
export function cleanResearchAreas(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const area = item.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!area || seen.has(area.toLowerCase())) continue;
    seen.add(area.toLowerCase());
    out.push(area);
    if (out.length >= MAX_RESEARCH_AREAS) break;
  }
  return out;
}

/** Unread messages for one side: those from the other person after they last read the chat. */
export function unreadCount(messages: { authorId: string; createdAt: Date }[], me: string, readAt: Date | null): number {
  return messages.filter((m) => m.authorId !== me && (!readAt || m.createdAt > readAt)).length;
}
