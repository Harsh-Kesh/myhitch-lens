/**
 * Research Studio rendering: turns a paper's sections (editor HTML with text tokens) into the finished paper, used by
 * the preview, print/PDF, Word export and sending it to publishing. Client-safe and pure.
 *
 * Tokens the writer types (the editor's toolbar inserts them):
 *   [@key] or [@key1; @key2]  a citation (a locator after a comma: [@key, p. 12])
 *   [^note text]              a footnote
 *   $x^2$                     inline maths (LaTeX)        $$E = mc^2$$  a numbered equation
 *   [[fig:label]]             place figure/table "label" here (on its own line)
 *   [fig:label] / [tab:label] refer to it ("Figure 2")
 */

import { buildBibliography, escapeHtml, isNumericStyle, type CitationStyle, type StoredReference } from "@/lib/research/citations";
import { latexToMathml } from "@/lib/research/math";
import type { PaperSection } from "@/lib/research/templates";

export interface PaperFigure {
  id: string;
  kind: "figure" | "table";
  /** Used in tokens: letters, digits, - and _. */
  label: string;
  caption: string;
  imageUrl?: string;
  /** A table's cells, first row is the header. */
  rows?: string[][];
  /** Where it came from, e.g. "Adapted from Smith (2020)". */
  source?: string;
}

export interface PaperDoc {
  title: string;
  abstract: string;
  keywords: string[];
  sections: PaperSection[];
  figures: PaperFigure[];
  references: StoredReference[];
  citationStyle: CitationStyle;
}

// ---------------------------------------------------------------------------
// Sanitising the editor's HTML
// ---------------------------------------------------------------------------

const ALLOWED_TAGS = new Set(["p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "a", "table", "thead", "tbody", "tr", "th", "td", "code", "pre", "hr"]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|template|noscript|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const escText = (s: string) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Keep only simple formatting tags (no attributes but a safe link href and table spans). The editor produces this
 * HTML, but it arrives from the browser, so the server cleans it before saving and the renderer cleans it again.
 */
export function sanitizeSectionHtml(html: string, maxChars = 200_000): string {
  const src = html.slice(0, maxChars).replace(DROP_WITH_CONTENT, "").replace(/<!--[\s\S]*?-->/g, "");
  return src
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (!part.startsWith("<")) return escText(part);
      const m = /^<\s*(\/)?\s*([a-zA-Z0-9]+)([^>]*)>$/.exec(part);
      if (!m) return "";
      const [, closing, rawName, attrs] = m;
      const name = rawName.toLowerCase();
      if (!ALLOWED_TAGS.has(name)) return "";
      if (closing) return name === "br" || name === "hr" ? "" : `</${name}>`;
      if (name === "a") {
        const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
        const url = (href?.[2] ?? href?.[3] ?? href?.[4] ?? "").trim();
        return /^(https?:\/\/|mailto:)/i.test(url) ? `<a href="${escapeHtml(url.replace(/&amp;/g, "&"))}" rel="noopener noreferrer nofollow" target="_blank">` : "<a>";
      }
      if (name === "td" || name === "th") {
        const span = (attr: string) => {
          const v = new RegExp(`\\b${attr}\\s*=\\s*["']?(\\d{1,2})`, "i").exec(attrs)?.[1];
          return v && Number(v) > 1 ? ` ${attr}="${Number(v)}"` : "";
        };
        return `<${name}${span("colspan")}${span("rowspan")}>`;
      }
      return name === "br" || name === "hr" ? `<${name}>` : `<${name}>`;
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Text and counts
// ---------------------------------------------------------------------------

const decode = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Plain text of editor HTML, one block per line. Tokens stay as typed. */
export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<\/(p|h2|h3|h4|li|blockquote|tr|pre)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/t[dh]>/gi, "\t")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The text a reader counts as words: tokens, maths and footnotes are left out. */
export function proseOf(text: string): string {
  return text
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\[\[(fig|tab):[\w-]+\]\]/g, " ")
    .replace(/\[\^[^\]]*\]/g, " ")
    .replace(/\[(@[^\]]+)\]/g, " ")
    .replace(/\[(fig|tab):[\w-]+\]/g, " Figure ")
    .replace(/\$(?!\s)[^$\n]+?\$/g, " x ");
}

export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
}

export function sectionWords(html: string): number {
  return countWords(proseOf(htmlToText(html)));
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

const CITE_RE = /\[((?:-?@[A-Za-z0-9_:.-]+(?:,[^;\]]*)?)(?:\s*;\s*-?@[A-Za-z0-9_:.-]+(?:,[^;\]]*)?)*)\]/g;
const FOOTNOTE_RE = /\[\^([^\]]{1,1000})\]/g;
const DISPLAY_MATH_RE = /\$\$([\s\S]{1,2000}?)\$\$/g;
const INLINE_MATH_RE = /\$(?!\s)([^$\n]{1,500}?)(?<!\s)\$(?!\d)/g;
const PLACE_RE = /\[\[(fig|tab):([\w-]{1,40})\]\]/g;
const FIGREF_RE = /\[(fig|tab):([\w-]{1,40})\]/g;

interface CiteItem {
  key: string;
  locator?: string;
}

function parseCluster(inner: string): CiteItem[] {
  return inner
    .split(";")
    .map((part) => {
      const m = /^\s*-?@([A-Za-z0-9_:.-]+)\s*(?:,\s*(.+))?$/.exec(part);
      return m ? { key: m[1], ...(m[2] ? { locator: m[2].trim().slice(0, 40) } : {}) } : null;
    })
    .filter((x): x is CiteItem => x !== null);
}

/** Citation keys in the order they are first cited across the sections. */
export function citedKeysInOrder(sections: { html: string }[]): string[] {
  const seen: string[] = [];
  for (const s of sections) {
    const text = decode(s.html.replace(/<[^>]+>/g, ""));
    for (const m of text.matchAll(CITE_RE)) for (const c of parseCluster(m[1])) if (!seen.includes(c.key)) seen.push(c.key);
  }
  return seen;
}

/** Labels of figures placed with [[fig:label]], in order. */
export function placedFigureLabels(sections: { html: string }[]): string[] {
  const out: string[] = [];
  for (const s of sections) for (const m of decode(s.html.replace(/<[^>]+>/g, "")).matchAll(PLACE_RE)) if (!out.includes(m[2])) out.push(m[2]);
  return out;
}

/** Labels referred to with [fig:label] / [tab:label]. */
export function referencedFigureLabels(sections: { html: string }[]): string[] {
  const out: string[] = [];
  for (const s of sections) for (const m of decode(s.html.replace(/<[^>]+>/g, "")).matchAll(FIGREF_RE)) if (!out.includes(m[2])) out.push(m[2]);
  return out;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export interface RenderedPaper {
  /** The sections with headings, as HTML. */
  bodyHtml: string;
  referencesHtml: string;
  footnotesHtml: string;
  citedKeys: string[];
  /** Keys cited in the text but not in the reference list. */
  missingKeys: string[];
  /** In the reference list but never cited. */
  uncitedKeys: string[];
  /** Figure/table numbers by label. */
  figureNumbers: Map<string, string>;
  unplacedFigures: string[];
  unknownFigureRefs: string[];
  equations: number;
}

function tableHtml(rows: string[][]): string {
  if (!rows.length) return "";
  const [head, ...body] = rows;
  const cells = (r: string[], tag: "th" | "td") => r.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("");
  return `<table class="paper-table"><thead><tr>${cells(head, "th")}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody></table>`;
}

function figureHtml(f: PaperFigure, number: string): string {
  const caption = `<figcaption><strong>${escapeHtml(number)}.</strong> ${escapeHtml(f.caption)}${f.source ? ` <span class="paper-figure-source">${escapeHtml(f.source)}</span>` : ""}</figcaption>`;
  if (f.kind === "table") return `<figure class="paper-figure paper-figure-table" id="${escapeHtml(`fig-${f.label}`)}">${caption}${tableHtml(f.rows ?? [])}</figure>`;
  const img = f.imageUrl && /^https?:\/\//i.test(f.imageUrl) ? `<img src="${escapeHtml(f.imageUrl)}" alt="${escapeHtml(f.caption)}">` : "";
  return `<figure class="paper-figure" id="${escapeHtml(`fig-${f.label}`)}">${img}${caption}</figure>`;
}

/** Apply `fn` to the text between tags only. */
const onText = (html: string, fn: (text: string) => string) =>
  html
    .split(/(<[^>]*>)/)
    .map((p) => (p.startsWith("<") ? p : fn(p)))
    .join("");

export interface RenderOptions {
  headingLevel?: 2 | 3;
  numberHeadings?: boolean;
  /** "mathml" (preview, print/PDF) or "text": the LaTeX as code, for Word and for the article editor. */
  mathAs?: "mathml" | "text";
}

export function renderPaper(doc: PaperDoc, opts: RenderOptions = {}): RenderedPaper {
  const mathText = opts.mathAs === "text";
  const level = opts.headingLevel ?? 2;
  const sections = doc.sections.map((s) => ({ ...s, html: sanitizeSectionHtml(s.html) }));
  const citedKeys = citedKeysInOrder(sections);
  const known = new Set(doc.references.map((r) => r.key));
  const bib = buildBibliography(doc.references, doc.citationStyle, citedKeys);

  // Figure numbers: placed ones in order, then the rest (they print at the end).
  const byLabel = new Map(doc.figures.map((f) => [f.label, f]));
  const placed = placedFigureLabels(sections).filter((l) => byLabel.has(l));
  const unplacedFigures = doc.figures.map((f) => f.label).filter((l) => !placed.includes(l));
  const figureNumbers = new Map<string, string>();
  let figN = 0;
  let tabN = 0;
  for (const label of [...placed, ...unplacedFigures]) {
    const f = byLabel.get(label)!;
    figureNumbers.set(label, f.kind === "table" ? `Table ${++tabN}` : `Figure ${++figN}`);
  }

  const footnotes: string[] = [];
  let equations = 0;
  const unknownFigureRefs: string[] = [];

  const renderText = (text: string): string => {
    // Work on decoded text so tokens match, then escape what is left as plain text.
    const raw = decode(text);
    const pieces: string[] = [];
    const tokenRe = new RegExp(`${DISPLAY_MATH_RE.source}|${PLACE_RE.source}|${FOOTNOTE_RE.source}|${CITE_RE.source}|${FIGREF_RE.source}|${INLINE_MATH_RE.source}`, "g");
    let last = 0;
    for (const m of raw.matchAll(tokenRe)) {
      pieces.push(escapeHtml(raw.slice(last, m.index)));
      last = (m.index ?? 0) + m[0].length;
      const tok = m[0];
      if (tok.startsWith("$$")) {
        equations += 1;
        pieces.push(`<span class="paper-equation">${mathText ? `<code>${escapeHtml(m[1].trim())}</code>` : latexToMathml(m[1], true)}<span class="paper-equation-no">(${equations})</span></span>`);
      } else if (tok.startsWith("[[")) {
        const f = byLabel.get(m[3]);
        pieces.push(f ? `</p>${figureHtml(f, figureNumbers.get(f.label)!)}<p>` : `<span class="paper-missing">[missing ${escapeHtml(m[2])}: ${escapeHtml(m[3])}]</span>`);
      } else if (tok.startsWith("[^")) {
        footnotes.push(m[4]);
        const n = footnotes.length;
        pieces.push(`<sup class="paper-fn-ref"><a href="#fn-${n}" id="fnref-${n}">${n}</a></sup>`);
      } else if (tok.startsWith("[@") || tok.startsWith("[-@")) {
        const items = parseCluster(m[5]);
        let html = bib.cite(items.map((i) => i.key));
        const loc = items.length === 1 ? items[0].locator : undefined;
        if (loc) html = /\)$/.test(html) ? html.replace(/\)$/, `, ${escapeHtml(loc)})`) : html.replace(/\]$/, `, ${escapeHtml(loc)}]`);
        pieces.push(`<span class="paper-cite">${html}</span>`);
      } else if (/^\[(fig|tab):/.test(tok)) {
        const num = figureNumbers.get(m[7]);
        if (!num && !unknownFigureRefs.includes(m[7])) unknownFigureRefs.push(m[7]);
        pieces.push(num ? `<a class="paper-figref" href="#fig-${escapeHtml(m[7])}">${num}</a>` : `<span class="paper-missing">${m[6] === "tab" ? "Table" : "Figure"} ??</span>`);
      } else if (tok.startsWith("$")) {
        pieces.push(mathText ? `<code>${escapeHtml(m[8])}</code>` : latexToMathml(m[8], false));
      } else {
        pieces.push(escapeHtml(tok));
      }
    }
    pieces.push(escapeHtml(raw.slice(last)));
    return pieces.join("");
  };

  let bodyHtml = "";
  sections.forEach((s, i) => {
    const heading = `${opts.numberHeadings ? `${i + 1}. ` : ""}${s.heading}`;
    const body = onText(s.html, renderText).replace(/<p>\s*<\/p>/g, "");
    bodyHtml += `<section class="paper-section" id="sec-${escapeHtml(s.id)}"><h${level}>${escapeHtml(heading)}</h${level}>${body}</section>`;
  });
  if (unplacedFigures.length) {
    bodyHtml += `<section class="paper-section paper-figures"><h${level}>Figures and tables</h${level}>${unplacedFigures.map((l) => figureHtml(byLabel.get(l)!, figureNumbers.get(l)!)).join("")}</section>`;
  }

  const numeric = isNumericStyle(doc.citationStyle);
  const referencesHtml = bib.entries.length
    ? `<section class="paper-references"><h${level}>References</h${level}><ol class="paper-reflist${numeric ? " paper-reflist-numbered" : ""}">${bib.entries.map((en) => `<li id="ref-${escapeHtml(en.key)}">${en.html}</li>`).join("")}</ol></section>`
    : "";
  const footnotesHtml = footnotes.length
    ? `<section class="paper-footnotes"><h${level}>Notes</h${level}><ol>${footnotes.map((f, i) => `<li id="fn-${i + 1}">${escapeHtml(f)} <a href="#fnref-${i + 1}" aria-label="Back to text">↩</a></li>`).join("")}</ol></section>`
    : "";

  return {
    bodyHtml,
    referencesHtml,
    footnotesHtml,
    citedKeys,
    missingKeys: citedKeys.filter((k) => !known.has(k)),
    uncitedKeys: doc.references.map((r) => r.key).filter((k) => !citedKeys.includes(k)),
    figureNumbers,
    unplacedFigures,
    unknownFigureRefs,
    equations,
  };
}

/** Styles shared by the preview, the print view and the Word export. */
export const PAPER_CSS = `
.paper{font-family:Georgia,'Times New Roman',serif;color:#1f2933;line-height:1.65;font-size:15px}
.paper h1{font-size:26px;line-height:1.25;margin:0 0 8px}
.paper h2{font-size:19px;margin:28px 0 8px}
.paper h3{font-size:16px;margin:20px 0 6px}
.paper p{margin:0 0 12px}
.paper .paper-meta{color:#52606d;font-size:13px;margin-bottom:18px}
.paper .paper-abstract{background:#f5f8fb;border-left:3px solid #1a7fb4;padding:12px 16px;margin:16px 0}
.paper .paper-keywords{font-size:13px;color:#52606d}
.paper .paper-figure{margin:18px 0;text-align:center}
.paper .paper-figure img{max-width:100%;height:auto}
.paper figcaption{font-size:13px;color:#3e4c59;margin:6px 0;text-align:left}
.paper .paper-figure-source{color:#7b8794}
.paper table{border-collapse:collapse;width:100%;font-size:13px;margin:6px 0}
.paper th,.paper td{border:1px solid #cbd2d9;padding:5px 8px;text-align:left;vertical-align:top}
.paper th{background:#f0f4f8}
.paper .paper-equation{display:flex;align-items:center;justify-content:center;gap:24px;margin:12px 0}
.paper .paper-equation-no{color:#52606d}
.paper .paper-reflist{padding-left:0;list-style:none}
.paper .paper-reflist li{padding-left:28px;text-indent:-28px;margin-bottom:8px}
.paper .paper-reflist-numbered li{padding-left:0;text-indent:0}
.paper .paper-footnotes{font-size:13px}
.paper .paper-missing{background:#fff3cd;color:#8a5a00;padding:0 3px;border-radius:3px}
.paper .paper-declaration{font-size:13px;border-top:1px solid #cbd2d9;margin-top:24px;padding-top:12px}
.paper a{color:#1a7fb4}
`;
