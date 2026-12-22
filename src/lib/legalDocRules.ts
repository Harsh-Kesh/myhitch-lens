/**
 * Legal documents MYHitch NexBoard sends to Lens (platform data standard, "Legal documents and legal matters"). Pure:
 * no database, so the tests run these directly. legalDocs.ts stores and reads them.
 *
 * Lens shows NexBoard's documents for platform "lens" and the group documents ("group": privacy, cookies, acceptable
 * use, complaints), in Australia and in English. Anything else is kept and listed, never shown.
 */
import { createHash } from "node:crypto";
import { Marked, type Tokens } from "marked";

export const ACCEPTANCE = ["none", "new_users", "everyone_at_next_sign_in"] as const;
export const PLACES = ["sign_up", "sign_in", "checkout", "listing", "submission"] as const;
export type Place = (typeof PLACES)[number];
const NEXBOARD_PLATFORMS = ["group", "pass", "mart", "lens", "nexus", "connect", "impact", "jetnrest", "app", "business", "deal_room"];
export const SHOWN_PLATFORMS = ["lens", "group"];
export const COUNTRY = "AU";
export const LANGUAGE = "en";

/** Where each document is shown: the two footer pages, and /legal/<type> for every other type. */
export const pagePath = (type: string) => (type === "terms_of_use" ? "/terms" : type === "privacy_policy" ? "/privacy" : `/legal/${type}`);

/** Accepted when an article is submitted; every other document that needs accepting is accepted at checkout. */
export const SUBMISSION_TYPES = ["creator_agreement"];
export const placeOf = (type: string): Place => (SUBMISSION_TYPES.includes(type) ? "submission" : "checkout");

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

export interface DocRow {
  documentId: string;
  version: number;
  sendId: string;
  platform: string;
  type: string;
  title: string;
  country: string;
  language: string;
  effectiveFrom: Date;
  body: string;
  sha256: string;
  summaryOfChanges: string | null;
  acceptance: string;
  noticeDays: number;
  approvedAt: Date | null;
}

export type DocRefusal = { code: "hash_mismatch" | "version_exists" | "invalid_body" | "unknown_country" | "unknown_language"; reason: string };
type Head = { sendId: string; documentId: string; version: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isTime = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** A real ISO 3166 country or ISO 639-1 language: one the runtime can name. */
function known(kind: "region" | "language", code: string): boolean {
  try {
    return Boolean(new Intl.DisplayNames(["en"], { type: kind, fallback: "none" }).of(code));
  } catch {
    return false;
  }
}

/** The document in a POST body: { error } for a 400 (not a document), { refusal } for a 200 "refused", or the row to store. */
export function parseDocument(raw: unknown): { error: string } | { refusal: DocRefusal; head: Head } | { row: DocRow } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "The body must be a document." };
  const b = raw as Record<string, unknown>;
  if (!text(b.sendId, 200)) return { error: "sendId is required." };
  if (typeof b.documentId !== "string" || !UUID.test(b.documentId)) return { error: "documentId must be a UUID." };
  if (!Number.isInteger(b.version) || (b.version as number) < 1 || (b.version as number) > 1_000_000) return { error: "version must be a whole number from 1." };
  if (typeof b.type !== "string" || !/^[a-z0-9][a-z0-9_]{0,59}$/.test(b.type)) return { error: "type must be lower case letters, digits and _." };
  if (!text(b.title, 300)) return { error: "title is required (up to 300 characters)." };
  if (!isTime(b.effectiveFrom)) return { error: "effectiveFrom must be an ISO time." };
  if (typeof b.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(b.sha256)) return { error: "sha256 must be 64 lower-case hex characters." };
  if (!(ACCEPTANCE as readonly unknown[]).includes(b.acceptance)) return { error: `acceptance must be one of ${ACCEPTANCE.join(", ")}.` };
  const noticeDays = b.noticeDays ?? 0;
  if (!Number.isInteger(noticeDays) || (noticeDays as number) < 0 || (noticeDays as number) > 365) return { error: "noticeDays must be a whole number from 0 to 365." };
  if (b.group !== undefined && typeof b.group !== "boolean") return { error: "group must be true or false." };
  if (b.platform != null && !NEXBOARD_PLATFORMS.includes(b.platform as string)) return { error: `platform must be one of ${NEXBOARD_PLATFORMS.join(", ")}.` };
  if (b.summaryOfChanges != null && (typeof b.summaryOfChanges !== "string" || b.summaryOfChanges.length > 8000)) return { error: "summaryOfChanges can be up to 8000 characters." };
  if (b.approvedAt != null && !isTime(b.approvedAt)) return { error: "approvedAt must be an ISO time." };

  const head = { sendId: b.sendId, documentId: b.documentId.toLowerCase(), version: b.version as number };
  const refused = (code: DocRefusal["code"], reason: string) => ({ refusal: { code, reason }, head });
  if (typeof b.body !== "string" || !b.body.trim()) return refused("invalid_body", "The document has no text.");
  if (b.body.length > 1_000_000) return refused("invalid_body", "The text is over 1,000,000 characters.");
  if (b.body.includes("\u0000")) return refused("invalid_body", "The text has a character that can't be stored.");
  if (sha256(b.body) !== b.sha256) return refused("hash_mismatch", "The text doesn't match its SHA-256.");
  if (typeof b.country !== "string" || !/^[A-Z]{2}$/.test(b.country) || b.country === "ZZ" || !known("region", b.country)) return refused("unknown_country", `${String(b.country).slice(0, 20)} isn't an ISO 3166 country.`);
  if (typeof b.language !== "string" || !/^[a-z]{2}$/.test(b.language) || !known("language", b.language)) return refused("unknown_language", `${String(b.language).slice(0, 20)} isn't an ISO 639-1 language.`);
  return {
    row: {
      ...head,
      platform: b.group === true ? "group" : typeof b.platform === "string" ? b.platform : "lens",
      type: b.type,
      title: b.title.trim(),
      country: b.country,
      language: b.language,
      effectiveFrom: new Date(b.effectiveFrom),
      body: b.body,
      sha256: b.sha256,
      summaryOfChanges: typeof b.summaryOfChanges === "string" ? b.summaryOfChanges.trim() || null : null,
      acceptance: b.acceptance as string,
      noticeDays: noticeDays as number,
      approvedAt: typeof b.approvedAt === "string" ? new Date(b.approvedAt) : null,
    },
  };
}

type Version = Pick<DocRow, "documentId" | "version" | "platform" | "type" | "country" | "language" | "effectiveFrom" | "sha256">;

/** Whether Lens shows this document at all (its own and the group's, Australia, English). */
export const shownHere = (v: Pick<Version, "platform" | "country" | "language">) => SHOWN_PLATFORMS.includes(v.platform) && v.country === COUNTRY && v.language === LANGUAGE;

/** Rows as documents: each one's versions, the live one (the highest that has started) and the next scheduled one. */
export function documentsOf<V extends Version>(rows: V[], now = Date.now()) {
  const byId = new Map<string, V[]>();
  for (const r of rows) byId.set(r.documentId, [...(byId.get(r.documentId) ?? []), r]);
  return [...byId.values()].map((versions) => {
    versions.sort((a, b) => a.version - b.version);
    const started = versions.filter((v) => v.effectiveFrom.getTime() <= now);
    const live = started.length ? started[started.length - 1] : null;
    const next = versions.filter((v) => v.effectiveFrom.getTime() > now && v.version > (live?.version ?? 0)).sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0] ?? null;
    return { versions, live: live && shownHere(live) ? live : null, next: next && shownHere(next) ? next : null, latest: versions[versions.length - 1] };
  });
}

/** stored, scheduled or live, for one version among all the versions of its document. */
export function statusOf(row: Version, rows: Version[], now = Date.now()): "stored" | "scheduled" | "live" {
  const doc = documentsOf(rows.filter((r) => r.documentId === row.documentId), now)[0];
  if (doc?.live?.version === row.version) return "live";
  if (doc?.next?.version === row.version) return "scheduled";
  return "stored";
}

/** The live version shown for a type: Lens's own before the group's. */
export function liveFor<V extends Version>(rows: V[], type: string, now = Date.now()): V | null {
  const live = documentsOf(rows, now).flatMap((d) => (d.live && d.live.type === type ? [d.live] : []));
  return live.find((v) => v.platform === "lens") ?? live.find((v) => v.platform === "group") ?? null;
}

/** One live version per type (Lens's own before the group's), for the public /legal list. */
export function liveByType<V extends Version>(rows: V[], now = Date.now()): V[] {
  const types = new Set(documentsOf(rows, now).flatMap((d) => (d.live ? [d.live.type] : [])));
  return [...types].flatMap((t) => liveFor(rows, t, now) ?? []);
}

/** Pages that still show legal text NexBoard did not send. Each leaves the list once NexBoard's version of it is live. */
export function handTyped(liveTypes: Set<string>): { path: string; title: string }[] {
  return [
    { type: "terms_of_use", path: "/terms", title: "Terms of Service (links to MYHitch's main site until NexBoard's version is live)" },
    { type: "privacy_policy", path: "/privacy", title: "Privacy Policy (links to MYHitch's main site until NexBoard's version is live)" },
    { type: "creator_agreement", path: "/submit", title: "Author Content Terms, accepted when an article is submitted (draft text typed into Lens)" },
  ]
    .filter((p) => !liveTypes.has(p.type))
    .map(({ path, title }) => ({ path, title }));
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Markdown with raw HTML switched off: HTML in the text is shown as text, images as their alt text, and only web,
// mail and in-page links are kept.
const markdown = new Marked({
  gfm: true,
  async: false,
  renderer: {
    html: ({ text: t }: Tokens.HTML | Tokens.Tag) => escapeHtml(t),
    image: ({ text: t }: Tokens.Image) => escapeHtml(t),
    link({ href, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      return /^(https?:|mailto:|#|\/)/i.test(href) ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${inner}</a>` : inner;
    },
  },
});

/** A document's Markdown as HTML that is safe to put in the page. */
export const renderMarkdown = (body: string) => markdown.parse(body) as string;
