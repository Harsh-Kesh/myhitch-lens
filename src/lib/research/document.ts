/**
 * The whole paper as one HTML document: title page, abstract and keywords, the sections, references, notes and the
 * AI use declaration. Used by the print/PDF view, the Word export and sending the paper to publishing. Client-safe.
 */

import { licenseLabel } from "@/lib/licenses";
import { escapeHtml } from "@/lib/research/citations";
import type { PaperView } from "@/lib/research/papers";
import { renderPaper, type PaperDoc, type RenderOptions } from "@/lib/research/render";
import { templateById } from "@/lib/research/templates";

export interface PaperMeta {
  authors: string[];
  institution: string | null;
  typeName: string;
  /** ISO date shown on the title page. */
  date: string;
  licenseLabel: string;
  aiDeclaration: { statement: string | null; tools: { name: string; count: number }[] };
  award?: string | null;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function declarationHtml(meta: PaperMeta, level: 2 | 3 = 2): string {
  const tools = meta.aiDeclaration.tools;
  const list = tools.length
    ? `<p>AI tools used in the MYHitch Lens Research Studio:</p><ul>${tools.map((t) => `<li>${escapeHtml(t.name)} (${t.count} use${t.count === 1 ? "" : "s"})</li>`).join("")}</ul>`
    : "<p>No Research Studio AI tools were used on this paper.</p>";
  const statement = meta.aiDeclaration.statement ? `<p><strong>Author's statement:</strong> ${escapeHtml(meta.aiDeclaration.statement)}</p>` : "<p><em>The author has not yet completed this declaration.</em></p>";
  return `<section class="paper-declaration"><h${level}>AI use declaration</h${level}>${statement}${list}</section>`;
}

/**
 * The full paper. `titlePage` adds the title block (print, Word); publishing leaves it out because the article has
 * its own title and byline.
 */
export function paperDocumentHtml(doc: PaperDoc, meta: PaperMeta, opts: RenderOptions & { titlePage: boolean }): string {
  const level = opts.headingLevel ?? 2;
  const r = renderPaper(doc, opts);
  const titleBlock = opts.titlePage
    ? `<header class="paper-titlepage"><p class="paper-meta">${escapeHtml(meta.typeName)}</p><h1>${escapeHtml(doc.title || "Untitled paper")}</h1><p class="paper-authors"><strong>${escapeHtml(meta.authors.join(", "))}</strong></p>${meta.institution ? `<p class="paper-meta">${escapeHtml(meta.institution)}</p>` : ""}<p class="paper-meta">${escapeHtml(formatDate(meta.date))} · ${escapeHtml(meta.licenseLabel)}${meta.award ? ` · ${escapeHtml(meta.award)}` : ""}</p></header>`
    : "";
  const abstract = doc.abstract.trim()
    ? `<section class="paper-abstract"><h${level}>Abstract</h${level}>${doc.abstract
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p.trim())}</p>`)
        .join("")}</section>`
    : "";
  const keywords = doc.keywords.length ? `<p class="paper-keywords"><strong>Keywords:</strong> ${escapeHtml(doc.keywords.join("; "))}</p>` : "";
  return `${titleBlock}${abstract}${keywords}${r.bodyHtml}${r.referencesHtml}${r.footnotesHtml}${declarationHtml(meta, level)}`;
}

/** A Word-openable .doc: HTML with Office namespaces and print page setup. */
export function wordDocument(title: string, bodyHtml: string, css: string): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>@page{size:A4;margin:2.5cm}${css}.paper-titlepage{page-break-after:always;text-align:center;padding-top:6cm}</style></head><body><div class="paper">${bodyHtml}</div></body></html>`;
}

/** The renderable paper from the workspace's view of it. */
export function docOfView(v: Pick<PaperView, "title" | "abstract" | "keywords" | "sections" | "figures" | "references" | "citationStyle">): PaperDoc {
  return { title: v.title, abstract: v.abstract, keywords: v.keywords, sections: v.sections, figures: v.figures, references: v.references.map((r) => ({ key: r.key, data: r.data })), citationStyle: v.citationStyle };
}

export function metaOfView(v: Pick<PaperView, "owner" | "members" | "institution" | "paperType" | "updatedAt" | "license" | "aiStatement" | "aiUses" | "award">): PaperMeta {
  return {
    authors: [v.owner.name, ...v.members.filter((m) => m.role === "coauthor").map((m) => m.name)],
    institution: v.institution?.name ?? null,
    typeName: templateById(v.paperType).name,
    date: v.updatedAt,
    licenseLabel: licenseLabel(v.license),
    aiDeclaration: { statement: v.aiStatement, tools: v.aiUses.map((u) => ({ name: u.name, count: u.count })) },
    award: v.award,
  };
}
