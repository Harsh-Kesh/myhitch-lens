/**
 * The words on a magazine page, field by field, so the studio's AI tools can read them (writing check, content check,
 * translation, social posts) and write changes back into the right block. Plain data with no server imports.
 *
 * Only words readers see are listed: links, colours and image addresses never are, and neither are people's names,
 * company names in a team list or contact details, which a translation or rewrite must not change.
 */

import { LIMITS, type Block, type PageDesign } from "./businessPageDesign";

export interface TextField {
  /** "blockId/field" or "blockId/items/2/title": unique on the page, and how a change finds its way back. */
  key: string;
  /** What the field is, for people ("Card 2 title"). */
  label: string;
  text: string;
  max: number;
}

type Spec = { field: string; label: string; max: number };

/** The text fields of each block type that holds words. */
const FIELDS: Partial<Record<Block["type"], Spec[]>> = {
  heading: [{ field: "text", label: "Heading", max: LIMITS.heading }],
  text: [{ field: "text", label: "Text", max: LIMITS.text }],
  label: [{ field: "text", label: "Label", max: 60 }],
  hero: [
    { field: "heading", label: "Banner headline", max: LIMITS.heading },
    { field: "text", label: "Banner line", max: 300 },
  ],
  image: [{ field: "caption", label: "Image caption", max: LIMITS.caption }],
  imageText: [
    { field: "heading", label: "Heading", max: LIMITS.heading },
    { field: "text", label: "Text", max: LIMITS.text },
  ],
  quote: [{ field: "text", label: "Quote", max: LIMITS.quote }],
  callout: [
    { field: "heading", label: "Call-out heading", max: LIMITS.heading },
    { field: "text", label: "Call-out text", max: 600 },
    { field: "buttonLabel", label: "Call-out button", max: 60 },
  ],
  logos: [{ field: "title", label: "Client logos title", max: 80 }],
  button: [{ field: "label", label: "Button", max: 60 }],
  video: [{ field: "title", label: "Video title", max: 120 }],
  qr: [{ field: "label", label: "QR code label", max: 80 }],
};

/** List blocks: each item's fields. */
const ITEM_FIELDS: Partial<Record<Block["type"], { noun: string; fields: Spec[] }>> = {
  cards: {
    noun: "Card",
    fields: [
      { field: "title", label: "title", max: 80 },
      { field: "text", label: "text", max: 400 },
    ],
  },
  team: { noun: "Team member", fields: [{ field: "role", label: "role", max: 80 }] },
  timeline: { noun: "Timeline step", fields: [{ field: "text", label: "text", max: 200 }] },
  stats: { noun: "Key number", fields: [{ field: "label", label: "label", max: 60 }] },
};

/** Every text field on the page that has words in it, in page order. Hidden blocks are left out. */
export function pageTextFields(page: PageDesign): TextField[] {
  const out: TextField[] = [];
  const push = (key: string, label: string, text: unknown, max: number) => {
    if (typeof text === "string" && text.trim()) out.push({ key, label, text, max });
  };
  for (const block of page.blocks) {
    if (block.hidden) continue;
    const b = block as unknown as Record<string, unknown>;
    for (const f of FIELDS[block.type] ?? []) push(`${block.id}/${f.field}`, f.label, b[f.field], f.max);
    const list = ITEM_FIELDS[block.type];
    if (list && Array.isArray(b.items)) {
      (b.items as Record<string, unknown>[]).forEach((item, i) => {
        for (const f of list.fields) push(`${block.id}/items/${i}/${f.field}`, `${list.noun} ${i + 1} ${f.label}`, item[f.field], f.max);
      });
    }
    if (block.type === "list") block.items.forEach((item, i) => push(`${block.id}/items/${i}`, `List item ${i + 1}`, item, LIMITS.listItem));
  }
  return out;
}

/**
 * The page's words as plain text, one field per paragraph, for the AI tools that read a whole page. A key number is
 * read with its value ("2012 Year founded"): the label alone looks like a number is missing.
 */
export function pagePlainText(pages: PageDesign[]): string {
  return pages
    .flatMap((p) => {
      const values = new Map<string, string>();
      for (const b of p.blocks) {
        if (b.type === "stats") b.items.forEach((item, i) => item.value && values.set(`${b.id}/items/${i}/label`, item.value));
      }
      return pageTextFields(p).map((f) => (values.has(f.key) ? `${values.get(f.key)} ${f.text}` : f.text));
    })
    .join("\n\n")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

/**
 * The page with new words in some fields: [changes] maps a field key (from pageTextFields) to its new text. Keys
 * that don't match a field on the page are ignored, and text is cut to the field's limit. Returns the same page
 * when nothing changed.
 */
export function applyTextChanges(page: PageDesign, changes: Record<string, string>): PageDesign {
  const fields = new Map(pageTextFields(page).map((f) => [f.key, f]));
  let changed = false;
  const blocks = page.blocks.map((block) => {
    let next: Record<string, unknown> | null = null;
    for (const [key, raw] of Object.entries(changes)) {
      const field = fields.get(key);
      if (!field || typeof raw !== "string") continue;
      const [id, ...path] = key.split("/");
      if (id !== block.id) continue;
      const text = raw.slice(0, field.max);
      if (text === field.text) continue;
      next ??= structuredClone(block) as unknown as Record<string, unknown>;
      if (path.length === 1) next[path[0]] = text;
      else if (path.length === 2 && path[0] === "items") (next.items as unknown[])[Number(path[1])] = text;
      else if (path.length === 3 && path[0] === "items") ((next.items as Record<string, unknown>[])[Number(path[1])] ??= {})[path[2]] = text;
      changed = true;
    }
    return next ? (next as unknown as Block) : block;
  });
  return changed ? { ...page, blocks } : page;
}

/**
 * Put a writing-check fix into the page: the first field holding [original] gets [suggestion] in its place.
 * Returns null when the text is no longer on the page (it was edited since the check).
 */
export function applyFix(page: PageDesign, original: string, suggestion: string): PageDesign | null {
  if (!original) return null;
  const field = pageTextFields(page).find((f) => f.text.includes(original));
  if (!field) return null;
  return applyTextChanges(page, { [field.key]: field.text.replace(original, suggestion) });
}
