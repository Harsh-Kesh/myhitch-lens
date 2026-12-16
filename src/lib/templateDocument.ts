/**
 * Article templates as MYHitch NexBoard sends them (contract "Lens article templates and Exchange Hub approval",
 * plan 13zz11, Part 1). A template is JSON data only: no HTML, CSS, script or links. Every look value comes from a
 * fixed list, and Lens refuses anything else. Client-safe: no server imports.
 */

export const TEMPLATE_CONTENT_TYPES = ["Blog", "News", "Report", "Research Paper"] as const;
export const BLOCK_KINDS = ["text", "bullets", "numbered", "quote", "table", "image", "video"] as const;
export const TEMPLATE_FONTS = [
  "Outfit",
  "Inter",
  "Plus Jakarta Sans",
  "DM Sans",
  "Source Sans 3",
  "Lato",
  "Montserrat",
  "Playfair Display",
  "Lora",
  "Merriweather",
  "Source Serif 4",
  "Newsreader",
  "Fraunces",
  "EB Garamond",
  "Libre Baskerville",
] as const;
/** Lens's own #2DA4DF and #0F172A, and the official MYHitch colours. Written in upper case. */
export const TEMPLATE_COLOURS = [
  "#2DA4DF",
  "#0F172A",
  "#000000",
  "#020C3F",
  "#010C53",
  "#124D70",
  "#029ADD",
  "#59F1FF",
  "#FFFFFF",
  "#DDF5FF",
  "#C9F0FC",
  "#B2EAF9",
  "#8DDEF5",
  "#20A9E0",
] as const;
export const COVER_LAYOUTS = ["full_width", "inset", "beside_headline"] as const;
export const HEADING_STYLES = ["plain", "accent_rule", "accent_bar", "numbered"] as const;
export const BODY_WIDTHS = ["narrow", "standard"] as const;
export const QUOTE_STYLES = ["line", "large"] as const;

export type TemplateContentType = (typeof TEMPLATE_CONTENT_TYPES)[number];
export type BlockKind = (typeof BLOCK_KINDS)[number];
export type TemplateFont = (typeof TEMPLATE_FONTS)[number];
export type TemplateColour = (typeof TEMPLATE_COLOURS)[number];

export interface TemplateBlock {
  key: string;
  heading: string | null;
  kind: BlockKind;
  /** Every kind except bullets and numbered. */
  placeholder?: string;
  /** Bullets and numbered only. */
  items?: string[];
  required: boolean;
  boxed: boolean;
}

export interface TemplateLook {
  headingFont: TemplateFont;
  bodyFont: TemplateFont;
  accent: TemplateColour;
  headingColor: TemplateColour;
  boxBackground: TemplateColour;
  coverLayout: (typeof COVER_LAYOUTS)[number];
  headingStyle: (typeof HEADING_STYLES)[number];
  bodyWidth: (typeof BODY_WIDTHS)[number];
  dropCap: boolean;
  quoteStyle: (typeof QUOTE_STYLES)[number];
}

export interface TemplateDocument {
  id: string;
  version: number;
  name: string;
  description: string;
  contentType: TemplateContentType;
  blocks: TemplateBlock[];
  look: TemplateLook;
  approvedAt: string;
}

export type ParsedTemplate = { ok: true; value: TemplateDocument } | { ok: false; problems: string[] };

const ID = /^[a-z0-9_]{3,40}$/;
/** Article.template for a Research Studio paper: this prefix and its paper type. NexBoard template ids may not use it. */
export const RESEARCH_TEMPLATE_PREFIX = "research_";
const KEY = /^[a-z0-9_]{1,40}$/;
/** "[Add ...]" or "[Your ...]": at most 40 characters after Add or Your, no "]", "<", ">" or control characters inside. findPlaceholders catches every one. */
const PLACEHOLDER = /^\[(?:Add|Your) [^\]<>\u0000-\u001f\u007f]{0,39}\]$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
// control characters, and < or > so nothing in a template can pass for markup
const NOT_PLAIN = /[\u0000-\u001f\u007f<>]/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Refuses fields the contract does not define, rather than dropping them unseen. */
function onlyKnown(raw: Record<string, unknown>, known: readonly string[], at: string, problems: string[]) {
  const extra = Object.keys(raw).filter((k) => !known.includes(k));
  if (extra.length) problems.push(`${at} has fields the contract does not define: ${extra.join(", ")}.`);
}
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

function plainText(v: unknown, field: string, max: number, problems: string[]): string | null {
  if (typeof v !== "string" || v.trim().length === 0) {
    problems.push(`${field} must be text of 1 to ${max} characters.`);
    return null;
  }
  const t = v.trim();
  if (t.length > max) problems.push(`${field} must be at most ${max} characters.`);
  if (NOT_PLAIN.test(t)) problems.push(`${field} must be plain text (no control characters, < or >).`);
  return t;
}

function placeholderOk(v: unknown): v is string {
  return typeof v === "string" && PLACEHOLDER.test(v);
}

function parseBlock(raw: unknown, i: number, problems: string[]): TemplateBlock | null {
  const at = `blocks[${i}]`;
  if (!isObject(raw)) {
    problems.push(`${at} must be an object.`);
    return null;
  }
  const before = problems.length;
  onlyKnown(raw, ["key", "heading", "kind", "placeholder", "items", "required", "boxed"], at, problems);

  const key = raw.key;
  if (typeof key !== "string" || !KEY.test(key)) problems.push(`${at}.key must be 1 to 40 characters from a-z, 0-9 and _.`);

  let heading: string | null = null;
  if (raw.heading !== null) heading = plainText(raw.heading, `${at}.heading`, 80, problems);

  const kind = raw.kind;
  if (!oneOf(BLOCK_KINDS, kind)) problems.push(`${at}.kind must be one of ${BLOCK_KINDS.join(", ")}.`);
  const listKind = kind === "bullets" || kind === "numbered";

  let placeholder: string | undefined;
  let items: string[] | undefined;
  if (listKind) {
    if (raw.placeholder !== undefined) problems.push(`${at} is a list: give items, not a placeholder.`);
    if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 10) {
      problems.push(`${at}.items must hold 1 to 10 placeholders.`);
    } else {
      raw.items.forEach((item, j) => {
        if (!placeholderOk(item))
          problems.push(`${at}.items[${j}] must start with "[Add " or "[Your ", have at most 40 characters after Add or Your, and end with "]".`);
      });
      items = raw.items as string[];
    }
  } else if (kind !== undefined) {
    if (raw.items !== undefined) problems.push(`${at} is not a list: give a placeholder, not items.`);
    if (!placeholderOk(raw.placeholder))
      problems.push(`${at}.placeholder must start with "[Add " or "[Your ", have at most 40 characters after Add or Your, and end with "]".`);
    else placeholder = raw.placeholder;
  }

  if (typeof raw.required !== "boolean") problems.push(`${at}.required must be true or false.`);
  if (typeof raw.boxed !== "boolean") problems.push(`${at}.boxed must be true or false.`);
  if (raw.required === true && raw.heading === null) problems.push(`${at} is required, so it needs a heading.`);

  if (problems.length > before) return null;
  return {
    key: key as string,
    heading,
    kind: kind as BlockKind,
    ...(placeholder !== undefined ? { placeholder } : {}),
    ...(items !== undefined ? { items } : {}),
    required: raw.required as boolean,
    boxed: raw.boxed as boolean,
  };
}

function parseLook(raw: unknown, problems: string[]): TemplateLook | null {
  if (!isObject(raw)) {
    problems.push("look must be an object.");
    return null;
  }
  const before = problems.length;
  onlyKnown(raw, ["headingFont", "bodyFont", "accent", "headingColor", "boxBackground", "coverLayout", "headingStyle", "bodyWidth", "dropCap", "quoteStyle"], "look", problems);
  const font = (f: string) => {
    if (!oneOf(TEMPLATE_FONTS, raw[f])) problems.push(`look.${f} must be one of: ${TEMPLATE_FONTS.join(", ")}.`);
  };
  const colour = (f: string) => {
    if (!oneOf(TEMPLATE_COLOURS, raw[f])) problems.push(`look.${f} must be one of the allowed colours, in upper case: ${TEMPLATE_COLOURS.join(", ")}.`);
  };
  font("headingFont");
  font("bodyFont");
  colour("accent");
  colour("headingColor");
  colour("boxBackground");
  if (!oneOf(COVER_LAYOUTS, raw.coverLayout)) problems.push(`look.coverLayout must be one of ${COVER_LAYOUTS.join(", ")}.`);
  if (!oneOf(HEADING_STYLES, raw.headingStyle)) problems.push(`look.headingStyle must be one of ${HEADING_STYLES.join(", ")}.`);
  if (!oneOf(BODY_WIDTHS, raw.bodyWidth)) problems.push(`look.bodyWidth must be one of ${BODY_WIDTHS.join(", ")}.`);
  if (typeof raw.dropCap !== "boolean") problems.push("look.dropCap must be true or false.");
  if (!oneOf(QUOTE_STYLES, raw.quoteStyle)) problems.push(`look.quoteStyle must be one of ${QUOTE_STYLES.join(", ")}.`);
  if (problems.length > before) return null;
  return {
    headingFont: raw.headingFont as TemplateFont,
    bodyFont: raw.bodyFont as TemplateFont,
    accent: raw.accent as TemplateColour,
    headingColor: raw.headingColor as TemplateColour,
    boxBackground: raw.boxBackground as TemplateColour,
    coverLayout: raw.coverLayout as TemplateLook["coverLayout"],
    headingStyle: raw.headingStyle as TemplateLook["headingStyle"],
    bodyWidth: raw.bodyWidth as TemplateLook["bodyWidth"],
    dropCap: raw.dropCap as boolean,
    quoteStyle: raw.quoteStyle as TemplateLook["quoteStyle"],
  };
}

/**
 * Checks a template document against every rule of the contract. Every broken rule is reported at once, so the
 * whole body can be refused with the full list (nothing is half-saved). A field the contract does not define is refused.
 */
export function parseTemplateDocument(raw: unknown): ParsedTemplate {
  const problems: string[] = [];
  if (!isObject(raw)) return { ok: false, problems: ["The body must be a template document (a JSON object)."] };
  onlyKnown(raw, ["id", "version", "name", "description", "contentType", "blocks", "look", "approvedAt"], "The template", problems);

  if (typeof raw.id !== "string" || !ID.test(raw.id)) problems.push("id must be 3 to 40 characters from a-z, 0-9 and _.");
  else if (raw.id.startsWith(RESEARCH_TEMPLATE_PREFIX)) problems.push(`id may not start with "${RESEARCH_TEMPLATE_PREFIX}": that is kept for Research Studio papers.`);
  if (typeof raw.version !== "number" || !Number.isInteger(raw.version) || raw.version < 1 || raw.version > 1_000_000)
    problems.push("version must be a whole number from 1.");
  const name = plainText(raw.name, "name", 60, problems);
  const description = plainText(raw.description, "description", 200, problems);
  if (!oneOf(TEMPLATE_CONTENT_TYPES, raw.contentType)) problems.push(`contentType must be one of ${TEMPLATE_CONTENT_TYPES.join(", ")}.`);

  const blocks: TemplateBlock[] = [];
  if (!Array.isArray(raw.blocks) || raw.blocks.length < 1 || raw.blocks.length > 20) {
    problems.push("blocks must hold 1 to 20 blocks.");
  } else {
    raw.blocks.forEach((b, i) => {
      const block = parseBlock(b, i, problems);
      if (block) blocks.push(block);
    });
    const keys = raw.blocks.map((b) => (isObject(b) ? b.key : undefined)).filter((k): k is string => typeof k === "string");
    const dupes = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
    if (dupes.length) problems.push(`Block keys must be unique; repeated: ${dupes.join(", ")}.`);
    raw.blocks.forEach((b, i) => {
      if (isObject(b) && b.key === "cover") {
        if (i !== 0) problems.push("The cover block must be the first block.");
        if (b.kind !== "image") problems.push('The cover block must be of kind "image".');
      }
    });
  }

  const look = parseLook(raw.look, problems);

  if (typeof raw.approvedAt !== "string" || !ISO_TIME.test(raw.approvedAt) || Number.isNaN(Date.parse(raw.approvedAt)))
    problems.push("approvedAt must be an ISO 8601 time, e.g. 2026-12-20T04:00:00.000Z.");

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    value: {
      id: raw.id as string,
      version: raw.version as number,
      name: name!,
      description: description!,
      contentType: raw.contentType as TemplateContentType,
      blocks,
      look: look!,
      approvedAt: raw.approvedAt as string,
    },
  };
}

/** JSON with object keys sorted, so two documents compare equal whatever their key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Starting content: the blocks as editor (Tiptap) JSON
// ---------------------------------------------------------------------------------------------------------------

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string };

const headingNode = (text: string): Node => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const paragraph = (text: string): Node => ({ type: "paragraph", content: [{ type: "text", text }] });
const listItems = (items: string[]): Node[] => items.map((text) => ({ type: "listItem", content: [paragraph(text)] }));
const emptyCell = (type: "tableHeader" | "tableCell"): Node => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph" }] });
const row = (type: "tableHeader" | "tableCell"): Node => ({ type: "tableRow", content: [emptyCell(type), emptyCell(type), emptyCell(type)] });

function blockNodes(block: TemplateBlock): Node[] {
  const out: Node[] = block.heading ? [headingNode(block.heading)] : [];
  switch (block.kind) {
    case "bullets":
      out.push({ type: "bulletList", content: listItems(block.items ?? []) });
      break;
    case "numbered":
      out.push({ type: "orderedList", attrs: { start: 1 }, content: listItems(block.items ?? []) });
      break;
    case "quote":
      out.push({ type: "blockquote", content: [paragraph(block.placeholder ?? "")] });
      break;
    case "table":
      out.push({ type: "table", content: [row("tableHeader"), row("tableCell"), row("tableCell")] });
      out.push(paragraph(block.placeholder ?? ""));
      break;
    default: // text, image and video start as a paragraph holding the placeholder
      out.push(paragraph(block.placeholder ?? ""));
  }
  return out;
}

/** A new article's editor content for the template, as the JSON string the editor and the database store. */
export function documentContent(doc: Pick<TemplateDocument, "blocks">): string {
  return JSON.stringify({ type: "doc", content: doc.blocks.flatMap(blockNodes) });
}

// ---------------------------------------------------------------------------------------------------------------
// What the picker and the reading page need
// ---------------------------------------------------------------------------------------------------------------

/** What the picker shows for one template. */
export interface PickerTemplate {
  id: string;
  version: number;
  name: string;
  description: string;
  /** The blocks, in order, as short labels. */
  chips: string[];
}

const KIND_LABEL: Record<BlockKind, string> = {
  text: "Text",
  bullets: "Bullet list",
  numbered: "Numbered list",
  quote: "Quote",
  table: "Table",
  image: "Image",
  video: "Video",
};

export function pickerTemplateOf(doc: TemplateDocument): PickerTemplate {
  return {
    id: doc.id,
    version: doc.version,
    name: doc.name,
    description: doc.description,
    chips: doc.blocks.map((b) => b.heading ?? (b.key === "cover" ? "Cover" : KIND_LABEL[b.kind])),
  };
}

/** What a reading page or preview needs to show an article in its template's look. Serialisable. */
export interface TemplateView {
  id: string;
  version: number;
  name: string;
  look: TemplateLook;
  /** The first block is the cover (key "cover"); its heading, if it has one. */
  cover: { heading: string | null } | null;
  /** Headings of the blocks shown on a tinted box. */
  boxedHeadings: string[];
}

export function templateViewOf(doc: TemplateDocument): TemplateView {
  const first = doc.blocks[0];
  return {
    id: doc.id,
    version: doc.version,
    name: doc.name,
    look: doc.look,
    cover: first?.key === "cover" ? { heading: first.heading } : null,
    boxedHeadings: doc.blocks.filter((b) => b.boxed && b.heading).map((b) => b.heading as string),
  };
}

/** The CSS font stack for a template font: Outfit and Inter are the site's own, the rest come from lib/templateFonts.ts. */
export function fontVariable(font: TemplateFont): string {
  if (font === "Outfit") return "var(--font-outfit), sans-serif";
  if (font === "Inter") return "var(--font-inter), sans-serif";
  const serif = ["Playfair Display", "Lora", "Merriweather", "Source Serif 4", "Newsreader", "Fraunces", "EB Garamond", "Libre Baskerville"].includes(font);
  return `var(--font-tpl-${font.toLowerCase().replace(/ /g, "-")}), ${serif ? "serif" : "sans-serif"}`;
}

/** Headings of the required blocks, which must still be in the body to submit. */
export function requiredHeadings(doc: TemplateDocument): string[] {
  return doc.blocks.filter((b) => b.required && b.heading).map((b) => b.heading as string);
}

/** The level 2 headings in an article body (editor JSON), trimmed. */
export function h2HeadingsOf(contentJson: string): string[] {
  let doc: unknown;
  try {
    doc = JSON.parse(contentJson);
  } catch {
    return [];
  }
  const out: string[] = [];
  const textOf = (n: Node): string => (n.text ?? "") + (n.content ?? []).map(textOf).join("");
  const walk = (n: unknown) => {
    if (!isObject(n)) return;
    const node = n as unknown as Node;
    if (node.type === "heading" && node.attrs?.level === 2) out.push(textOf(node).trim());
    else node.content?.forEach(walk);
  };
  walk(doc);
  return out;
}

/** Template placeholders ("[Add ...]", "[Your ...]") still left in an article's text, each listed once. */
export function leftoverPlaceholders(text: string): string[] {
  return [...new Set(text.match(/\[(?:Add|Your) [^\]]{0,39}\]/g) ?? [])];
}

/** Required headings missing from the body (compared ignoring case and surrounding spaces). */
export function missingRequiredHeadings(required: string[], contentJson: string): string[] {
  const present = new Set(h2HeadingsOf(contentJson).map((h) => h.toLowerCase()));
  return required.filter((h) => !present.has(h.trim().toLowerCase()));
}
