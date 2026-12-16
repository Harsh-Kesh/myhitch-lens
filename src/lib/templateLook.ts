import { fontVariable, type TemplateView } from "./templateDocument";

/**
 * Turns a template version's look into what the reading page renders (contract 13zz11, look fields). Client-safe.
 * The page background, body text colour and mobile layout stay Lens's own.
 */

type Node = { type?: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string };

/** The CSS variables the look rules in globals.css read (".tpl-look"). */
export function lookStyle(view: TemplateView): Record<string, string> {
  const { look } = view;
  return {
    "--tpl-accent": look.accent,
    "--tpl-heading-color": look.headingColor,
    "--tpl-box": look.boxBackground,
    "--tpl-heading-font": fontVariable(look.headingFont),
    "--tpl-body-font": fontVariable(look.bodyFont),
  };
}

export interface LookParts {
  /** The cover image as its own document, when the layout takes it out of the body; null otherwise. */
  cover: string | null;
  /** The body in order: runs of blocks, each on a tinted box or not. */
  segments: { content: string; boxed: boolean }[];
}

const textOf = (n: Node): string => (n.text ?? "") + (n.content ?? []).map(textOf).join("");
const docOf = (nodes: Node[]) => JSON.stringify({ type: "doc", content: nodes });

/**
 * Splits an article body for its template's look: the cover (the first node, when it is an image and the layout is
 * full_width or beside_headline), and the boxed blocks (from a level 2 heading named in boxedHeadings to the next
 * level 2 heading). Content that is not editor JSON, or needs no split, is returned whole and untouched.
 */
export function splitForLook(content: string, view: TemplateView | null): LookParts {
  const whole: LookParts = { cover: null, segments: [{ content, boxed: false }] };
  if (!view) return whole;
  const wantsCover = view.cover !== null && view.look.coverLayout !== "inset";
  const boxed = new Set(view.boxedHeadings.map((h) => h.trim().toLowerCase()));
  if (!wantsCover && boxed.size === 0) return whole;

  let doc: Node;
  try {
    doc = JSON.parse(content) as Node;
  } catch {
    return whole;
  }
  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) return whole;
  let nodes = doc.content;

  let cover: string | null = null;
  if (wantsCover && (nodes[0]?.type === "image" || nodes[0]?.type === "figure") && nodes[0].attrs?.src) {
    cover = docOf([nodes[0]]);
    nodes = nodes.slice(1);
  }
  if (boxed.size === 0) return { cover, segments: [{ content: docOf(nodes), boxed: false }] };

  const runs: { nodes: Node[]; boxed: boolean }[] = [];
  for (const node of nodes) {
    if (node.type === "heading" && node.attrs?.level === 2) {
      const isBoxed = boxed.has(textOf(node).trim().toLowerCase());
      const last = runs[runs.length - 1];
      // a plain section after plain content continues the same run; a box always starts its own
      if (!isBoxed && last && !last.boxed) last.nodes.push(node);
      else runs.push({ nodes: [node], boxed: isBoxed });
    } else {
      const last = runs[runs.length - 1];
      if (last) last.nodes.push(node);
      else runs.push({ nodes: [node], boxed: false });
    }
  }
  if (runs.length === 0) runs.push({ nodes: [], boxed: false });
  return { cover, segments: runs.map((r) => ({ content: docOf(r.nodes), boxed: r.boxed })) };
}
