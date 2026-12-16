/**
 * Lens's legal matters as MYHitch NexBoard's lawyer sees them (platform data standard, legal_matters_v1). Pure: no
 * database, so the tests run these directly. legalMatters.ts reads the cases and carries out decisions.
 *
 * Where they come from (read only; nothing new is stored for a matter except NexBoard's decision):
 *   copyright_claim  a reader's copyright report on an article (DisputeTicket, reason "copyright")   copyright:<ticket id>
 *   counter_notice   the author's appeal against that takedown (the same ticket, appealStatus set)  counter:<ticket id>
 *   complaint        readers' reports about a comment (ModerationFlag, grouped by comment)          comment:<comment id>
 * Editorial appeals (plagiarism flag, category, editorial call) stay with Lens's editors: they are not legal matters.
 */

export const DECISION_ACTIONS = [
  "uphold", "reject", "remove_content", "restore_content", "suspend_account", "reinstate_account", "refund", "request_information",
  "refer_to_connect_lawyer", "close",
] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

export type Source = "copyright" | "counter" | "comment";
export type MatterStatus = "open" | "waiting" | "decided" | "closed";

export interface MatterItem {
  matterId: string;
  kind: "copyright_claim" | "counter_notice" | "complaint";
  status: MatterStatus;
  openedAt: string;
  updatedAt: string;
  dueAt: string | null;
  dueReason: string | null;
  risk: "low" | "medium" | "high" | "urgent";
  summary: string;
  subject: { type: "article" | "other"; id: string };
  actions: DecisionAction[];
  decisionId: string | null;
}

const KIND = { copyright: "copyright_claim", counter: "counter_notice", comment: "complaint" } as const;
const SUMMARY = {
  copyright: "Copyright claim on a published article",
  counter: "Counter-notice from an author against a copyright takedown of their article",
  comment: "Readers reported a comment on an article",
};

/** What a decision can do for each kind while the matter is open. */
export const ACTIONS: Record<Source, DecisionAction[]> = {
  copyright: ["remove_content", "reject"], // take the article down (as an editor's takedown does), or dismiss the claim
  counter: ["restore_content", "reject"], // put the article back, or let the takedown stand
  comment: ["remove_content", "reject"], // delete the comment, or dismiss the reports
};

export function parseMatterId(id: string): { source: Source; id: string } | null {
  const m = /^(copyright|counter|comment):([A-Za-z0-9_-]{1,100})$/.exec(id);
  return m ? { source: m[1] as Source, id: m[2] } : null;
}

const iso = (d: Date) => d.toISOString();
const latest = (...ds: (Date | null | undefined)[]) => new Date(Math.max(...ds.filter((d): d is Date => !!d).map((d) => d.getTime())));

/** One matter's list item from what Lens holds about it. */
export function matterItem(m: { source: Source; id: string; open: boolean; openedAt: Date; changedAt: (Date | null | undefined)[]; subjectId: string; decisionId: string | null }): MatterItem {
  const status: MatterStatus = m.open ? "open" : "closed";
  return {
    matterId: `${m.source}:${m.id}`,
    kind: KIND[m.source],
    status,
    openedAt: iso(m.openedAt),
    updatedAt: iso(latest(m.openedAt, ...m.changedAt)),
    dueAt: null,
    dueReason: null,
    risk: m.source === "comment" ? "low" : "medium",
    summary: SUMMARY[m.source],
    subject: m.source === "comment" ? { type: "other", id: m.subjectId } : { type: "article", id: m.subjectId },
    actions: m.open ? ACTIONS[m.source] : [],
    decisionId: m.decisionId,
  };
}

const DAY = 86_400_000;

/** Open ones; with `all`, also those closed in the last 90 days; with `since`, only those changed since then. Newest change first. */
export function selectMatters(items: MatterItem[], q: { all: boolean; since: string | null }, now = Date.now()): MatterItem[] {
  const since = q.since ? Date.parse(q.since) : null;
  return items
    .filter((m) => m.status !== "closed" || (q.all && Date.parse(m.updatedAt) >= now - 90 * DAY))
    .filter((m) => since === null || Date.parse(m.updatedAt) >= since)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.matterId.localeCompare(b.matterId));
}

const isTime = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));

/** status, since, limit, offset for GET legal/matters, or the sentence for a 400. */
export function parseMattersQuery(p: URLSearchParams): { ok: true; value: { all: boolean; since: string | null; limit: number; offset: number } } | { ok: false; error: string } {
  const status = p.get("status") ?? "open";
  if (status !== "open" && status !== "all") return { ok: false, error: "status must be open or all." };
  const since = p.get("since");
  if (since !== null && !isTime(since)) return { ok: false, error: "since must be an ISO time." };
  const num = (k: string, d: number) => (p.get(k) === null ? d : /^\d{1,9}$/.test(p.get(k)!) ? Number(p.get(k)) : NaN);
  const limit = num("limit", 100);
  const offset = num("offset", 0);
  if (!(limit >= 1 && limit <= 500)) return { ok: false, error: "limit must be from 1 to 500." };
  if (!(offset >= 0)) return { ok: false, error: "offset must be 0 or more." };
  return { ok: true, value: { all: status === "all", since: since ? new Date(since).toISOString() : null, limit, offset } };
}

export interface Decision {
  decisionId: string;
  action: DecisionAction;
  amountCents: number | null;
  reasons: string;
  messageToParties: string;
  decidedAt: string | null;
}

/** The decision in a POST body, or the sentence for a 400. */
export function parseDecision(raw: unknown): { ok: true; value: Decision } | { ok: false; error: string } {
  const b = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  if (typeof b.decisionId !== "string" || !b.decisionId.trim() || b.decisionId.length > 200) return { ok: false, error: "decisionId is required." };
  if (!(DECISION_ACTIONS as readonly unknown[]).includes(b.action)) return { ok: false, error: `action must be one of ${DECISION_ACTIONS.join(", ")}.` };
  if (b.amountCents != null && (!Number.isInteger(b.amountCents) || (b.amountCents as number) < 0)) return { ok: false, error: "amountCents must be a whole number of cents." };
  for (const k of ["reasons", "messageToParties"]) {
    if (b[k] != null && (typeof b[k] !== "string" || (b[k] as string).length > 8000)) return { ok: false, error: `${k} can be up to 8000 characters.` };
  }
  if (b.decidedAt != null && !isTime(b.decidedAt)) return { ok: false, error: "decidedAt must be an ISO time." };
  return {
    ok: true,
    value: {
      decisionId: b.decisionId,
      action: b.action as DecisionAction,
      amountCents: (b.amountCents as number | null | undefined) ?? null,
      reasons: typeof b.reasons === "string" ? b.reasons.trim() : "",
      messageToParties: typeof b.messageToParties === "string" ? b.messageToParties.trim() : "",
      decidedAt: typeof b.decidedAt === "string" ? new Date(b.decidedAt).toISOString() : null,
    },
  };
}
