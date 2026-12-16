/**
 * Independent Article Exchange: the template presets a standalone article starts from (spec section 2).
 * A template only pre-fills the editor with its default blocks; it is one block-based editor either way.
 * Client-safe: no server imports.
 *
 * Placeholder text is written as "[Add ...]" / "[Your ...]" on purpose: the pre-submit checklist
 * (lib/preSubmitCheck.ts) flags bracketed placeholders, so a left-over one blocks submission.
 *
 * Templates now come from MYHitch NexBoard (lib/templates.ts, contract 13zz11). The built-in version 1 documents
 * below are what NexBoard sends first; they stay as the picker's list while TEMPLATES_FROM_NEXBOARD is off.
 */

import { documentContent, type TemplateBlock, type TemplateDocument, type TemplateLook } from "./templateDocument";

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

const HOUSE_LOOK: TemplateLook = {
  headingFont: "Outfit",
  bodyFont: "Inter",
  accent: "#2DA4DF",
  headingColor: "#0F172A",
  boxBackground: "#DDF5FF",
  coverLayout: "inset",
  headingStyle: "plain",
  bodyWidth: "standard",
  dropCap: false,
  quoteStyle: "line",
};

const text = (key: string, heading: string | null, placeholder: string, required = false): TemplateBlock => ({
  key,
  heading,
  kind: "text",
  placeholder,
  required,
  boxed: false,
});
const list = (key: string, heading: string, kind: "bullets" | "numbered", items: string[], required = false): TemplateBlock => ({
  key,
  heading,
  kind,
  items,
  required,
  boxed: false,
});

/**
 * Version 1 of the three templates, as NexBoard sends them first (contract 13zz11, Part 1): today's blocks and
 * Lens's house look, so a version 1 article looks exactly as before. The picker uses these while
 * TEMPLATES_FROM_NEXBOARD is not "on", and they are the fallback for articles of version 1 that NexBoard has not sent.
 */
export const BUILTIN_TEMPLATES: Readonly<Record<TemplateId, TemplateDocument>> = {
  standard_editorial: {
    id: "standard_editorial",
    version: 1,
    name: "Standard Editorial",
    description: "News, general articles and opinions.",
    contentType: "Blog",
    blocks: [
      { key: "cover", heading: null, kind: "image", placeholder: "[Add a cover image with the image button]", required: false, boxed: false },
      text("introduction", "Introduction", "[Your opening: what happened and why]"),
      text("story", "The story", "[Add the body of your article]"),
      text("conclusion", "Conclusion", "[Your conclusion and key takeaway]"),
    ],
    look: HOUSE_LOOK,
    approvedAt: "2026-12-13T00:00:00.000Z",
  },
  academic_research: {
    id: "academic_research",
    version: 1,
    name: "Academic & Research",
    description: "Research articles with abstract, methodology, findings and references.",
    contentType: "Research Paper",
    blocks: [
      text("abstract", "Abstract", "[Your abstract, about 150-250 words]", true),
      text("methodology", "Methodology", "[Add your data, sample and methods]", true),
      text("findings", "Findings", "[Add your findings, citing (Author, 2026)]", true),
      text("discussion", "Discussion", "[Add what the findings mean]"),
      list("references", "References", "numbered", ["[Add reference: Author (Year). Title. Link]"], true),
    ],
    look: HOUSE_LOOK,
    approvedAt: "2026-12-13T00:00:00.000Z",
  },
  business_professional: {
    id: "business_professional",
    version: 1,
    name: "Business & Professional",
    description: "Industry insights, analysis and professional commentary.",
    contentType: "Report",
    blocks: [
      text("summary", "Executive summary", "[Your summary: situation, insight, advice]", true),
      list("insights", "Key insights", "bullets", ["[Add insight 1]", "[Add insight 2]", "[Add insight 3]"], true),
      text("data", "Data and charts", "[Add a chart or table, with its source]"),
      list("recommendations", "Recommendations", "numbered", ["[Add recommendation 1]", "[Add recommendation 2]"], true),
    ],
    look: HOUSE_LOOK,
    approvedAt: "2026-12-13T00:00:00.000Z",
  },
};

/** A new article's editor content for a built-in template, as the JSON string the editor and the database store. */
export function templateContent(id: TemplateId): string {
  return documentContent(BUILTIN_TEMPLATES[id]);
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
