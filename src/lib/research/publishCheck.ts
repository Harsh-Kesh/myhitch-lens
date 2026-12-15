/**
 * Sending a paper to publishing: the browser turns the finished paper into the article editor's TipTap JSON (that
 * needs a DOM), so the server checks the JSON against the paper it has stored before using it. The words must be the
 * stored paper's words (a converter may drop a little, never add), images must be the paper's own figures, and links
 * must be links the paper has. This keeps a supervisor's approval meaningful: what gets published is what was approved.
 */

/** Deep equality for JSON values, ignoring object key order (Postgres jsonb stores keys in its own order). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => sameJson(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  return ak.length === bk.length && ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && sameJson(ao[k], bo[k]));
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return NAMED[e.toLowerCase()] ?? "";
  });
}

/** Letters and digits only, lower-cased: spacing, punctuation and symbols differ between HTML and the editor's JSON. */
export function normalizeText(s: string): string {
  return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("");
}

export function textOfHtml(html: string): string {
  return decodeEntities(html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " "));
}

function attrValues(html: string, tag: string, attr: string): Set<string> {
  const out = new Set<string>();
  const re = new RegExp(`<${tag}\\b[^>]*?\\s${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, "gi");
  for (const m of html.matchAll(re)) out.add(decodeEntities(m[2] ?? m[3] ?? "").trim());
  return out;
}

interface JsonNode {
  type?: unknown;
  text?: unknown;
  attrs?: Record<string, unknown>;
  marks?: { type?: unknown; attrs?: Record<string, unknown> }[];
  content?: unknown;
}

function walk(node: JsonNode, acc: { text: string[]; images: string[]; links: string[] }, depth: number): boolean {
  if (depth > 60 || typeof node !== "object" || node === null) return false;
  if (typeof node.text === "string") acc.text.push(node.text);
  if (node.type === "image") {
    acc.images.push(String(node.attrs?.src ?? "").trim());
    if (typeof node.attrs?.caption === "string") acc.text.push(" ", node.attrs.caption, " ");
  }
  if (Array.isArray(node.marks)) {
    for (const m of node.marks) if (m?.type === "link") acc.links.push(String(m.attrs?.href ?? "").trim());
  }
  if (node.content !== undefined) {
    if (!Array.isArray(node.content)) return false;
    for (const c of node.content) {
      if (!walk(c as JsonNode, acc, depth + 1)) return false;
      acc.text.push(" ");
    }
  }
  return true;
}

/** True when `small` can be made from `big` only by leaving characters out. */
function isSubsequence(small: string, big: string): boolean {
  let j = 0;
  for (let i = 0; i < big.length && j < small.length; i++) if (big[i] === small[j]) j++;
  return j === small.length;
}

/** How much of the paper's text a converter may lose (e.g. text TipTap has no place for) before we refuse. */
export const MAX_TEXT_LOSS = 0.03;

export type PublishCheck = { ok: true } | { ok: false; reason: "unreadable" | "text" | "image" | "link" };

export function checkArticleAgainstPaper(articleJson: string, paperHtml: string): PublishCheck {
  let doc: JsonNode;
  try {
    doc = JSON.parse(articleJson) as JsonNode;
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (!doc || doc.type !== "doc") return { ok: false, reason: "unreadable" };
  const acc = { text: [] as string[], images: [] as string[], links: [] as string[] };
  if (!walk(doc, acc, 0)) return { ok: false, reason: "unreadable" };

  const sent = normalizeText(acc.text.join(""));
  const stored = normalizeText(textOfHtml(paperHtml));
  if (sent !== stored && !(sent.length >= stored.length * (1 - MAX_TEXT_LOSS) && isSubsequence(sent, stored))) return { ok: false, reason: "text" };

  const images = attrValues(paperHtml, "img", "src");
  if (acc.images.some((src) => !images.has(src))) return { ok: false, reason: "image" };
  const links = attrValues(paperHtml, "a", "href");
  if (acc.links.some((href) => !links.has(href))) return { ok: false, reason: "link" };
  return { ok: true };
}
