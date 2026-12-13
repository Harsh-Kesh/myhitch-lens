/**
 * Independent Article Exchange: the template presets a standalone article starts from (spec section 2).
 * A template only pre-fills the editor with its default blocks; it is one block-based editor either way.
 * Client-safe: no server imports.
 *
 * Placeholder text is written as "[Add ...]" / "[Your ...]" on purpose: the pre-submit checklist
 * (lib/preSubmitCheck.ts) flags bracketed placeholders, so a left-over one blocks submission.
 */

export type TemplateId = "standard_editorial" | "academic_research" | "business_professional";

export interface ArticleTemplate {
  id: TemplateId;
  label: string;
  /** What the template is for, shown on the picker. */
  description: string;
  /** The default blocks, in order, shown on the picker. */
  blocks: string[];
  /** The content type the submit panel starts on (the author can change it). */
  contentType: "Blog" | "News" | "Report" | "Research Paper";
}

/** The MVP templates. Visual Storytelling and Commercial & Product Review come in a later release. */
export const ARTICLE_TEMPLATES: readonly ArticleTemplate[] = [
  {
    id: "standard_editorial",
    label: "Standard Editorial",
    description: "News, general articles and opinions.",
    blocks: ["Headline", "Subtitle", "Cover", "Body", "Conclusion"],
    contentType: "Blog",
  },
  {
    id: "academic_research",
    label: "Academic & Research",
    description: "Research articles with abstract, methodology, findings and references.",
    blocks: ["Abstract", "Methodology", "Findings", "Citations", "References"],
    contentType: "Research Paper",
  },
  {
    id: "business_professional",
    label: "Business & Professional",
    description: "Industry insights, analysis and professional commentary.",
    blocks: ["Executive summary", "Insights", "Charts", "Recommendations"],
    contentType: "Report",
  },
];

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === "string" && ARTICLE_TEMPLATES.some((t) => t.id === value);
}

export function templateOf(id: string | null | undefined): ArticleTemplate | null {
  return ARTICLE_TEMPLATES.find((t) => t.id === id) ?? null;
}

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string };

const heading = (text: string): Node => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const paragraph = (text: string): Node => ({ type: "paragraph", content: [{ type: "text", text }] });
const bullets = (items: string[]): Node => ({
  type: "bulletList",
  content: items.map((text) => ({ type: "listItem", content: [paragraph(text)] })),
});
const ordered = (items: string[]): Node => ({
  type: "orderedList",
  attrs: { start: 1 },
  content: items.map((text) => ({ type: "listItem", content: [paragraph(text)] })),
});

/** The template's default blocks as editor (Tiptap) JSON. The headline is the title field and the subtitle is the excerpt. */
function blocksFor(id: TemplateId): Node[] {
  switch (id) {
    case "standard_editorial":
      return [
        paragraph("[Add a cover image with the image button]"),
        heading("Introduction"),
        paragraph("[Your opening: what happened and why]"),
        heading("The story"),
        paragraph("[Add the body of your article]"),
        heading("Conclusion"),
        paragraph("[Your conclusion and key takeaway]"),
      ];
    case "academic_research":
      return [
        heading("Abstract"),
        paragraph("[Your abstract, about 150-250 words]"),
        heading("Methodology"),
        paragraph("[Add your data, sample and methods]"),
        heading("Findings"),
        paragraph("[Add your findings, citing (Author, 2026)]"),
        heading("Discussion"),
        paragraph("[Add what the findings mean]"),
        heading("References"),
        ordered(["[Add reference: Author (Year). Title. Link]"]),
      ];
    case "business_professional":
      return [
        heading("Executive summary"),
        paragraph("[Your summary: situation, insight, advice]"),
        heading("Key insights"),
        bullets(["[Add insight 1]", "[Add insight 2]", "[Add insight 3]"]),
        heading("Data and charts"),
        paragraph("[Add a chart or table, with its source]"),
        heading("Recommendations"),
        ordered(["[Add recommendation 1]", "[Add recommendation 2]"]),
      ];
  }
}

/** A new article's editor content for the template, as the JSON string the editor and the database store. */
export function templateContent(id: TemplateId): string {
  return JSON.stringify({ type: "doc", content: blocksFor(id) });
}

/** Languages offered for an article (spec: language is a required field). */
export const ARTICLE_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "zh", label: "Chinese" },
  { code: "hi", label: "Hindi" },
  { code: "ar", label: "Arabic" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "id", label: "Indonesian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "vi", label: "Vietnamese" },
  { code: "si", label: "Sinhala" },
  { code: "ta", label: "Tamil" },
];

export function isLanguageCode(value: unknown): value is string {
  return typeof value === "string" && ARTICLE_LANGUAGES.some((l) => l.code === value);
}

export function languageLabel(code: string): string {
  return ARTICLE_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

/** Reading time at ~200 words a minute, never under a minute. */
export function readingMinutes(wordCount: number): number {
  return Math.max(1, Math.round(wordCount / 200));
}
