/**
 * The paper health report's checks that need no AI and no network: citations against the reference list, reference
 * details, structure and word limits, figures and tables, required statements, and the readiness score. The server
 * adds the Crossref reference check, Copyleaks originality and AI-text signal, and the AI review. Client-safe and pure.
 *
 * Nothing here decides anything about the student: every check is guidance, and the AI-text signal never counts
 * toward the score (a person reviews it).
 */

import { isNumericStyle, REF_TYPE_LABELS, type StoredReference } from "@/lib/research/citations";
import { countWords, htmlToText, placedFigureLabels, proseOf, referencedFigureLabels, renderPaper, sectionWords, type PaperDoc } from "@/lib/research/render";
import { STATEMENT_LABELS, STATEMENT_PATTERNS, type PaperTemplate } from "@/lib/research/templates";

export const HEALTH_CHECKS = [
  { id: "originality", title: "Originality report" },
  { id: "ai_text", title: "AI-text signal (for your supervisor)" },
  { id: "citations", title: "Citations match the reference list" },
  { id: "references_real", title: "References can be found (Crossref)" },
  { id: "retractions", title: "Retracted papers" },
  { id: "reference_format", title: "Reference details and style" },
  { id: "structure", title: "Structure, abstract and word limits" },
  { id: "claims", title: "Claims backed by evidence" },
  { id: "methods", title: "Methods and statistics consistency" },
  { id: "figures", title: "Figures and tables" },
  { id: "statements", title: "Ethics and compliance statements" },
  { id: "peer_review", title: "AI mock peer review" },
  { id: "rubric", title: "Rubric check" },
  { id: "readiness", title: "Readiness score" },
] as const;

export type HealthCheckId = (typeof HEALTH_CHECKS)[number]["id"];
export type CheckStatus = "pass" | "warn" | "fail" | "info" | "pending";

export interface HealthCheck {
  id: HealthCheckId;
  title: string;
  status: CheckStatus;
  summary: string;
  items: string[];
}

export const titleOf = (id: HealthCheckId) => HEALTH_CHECKS.find((c) => c.id === id)!.title;

const check = (id: HealthCheckId, status: CheckStatus, summary: string, items: string[] = []): HealthCheck => ({ id, title: titleOf(id), status, summary, items: items.slice(0, 40) });

export interface ReferenceStatus {
  doiStatus: string | null;
  retracted: boolean;
}

// ---------------------------------------------------------------------------
// Individual checks
// ---------------------------------------------------------------------------

export function citationsCheck(doc: PaperDoc): HealthCheck {
  const r = renderPaper(doc);
  const words = doc.sections.reduce((n, s) => n + sectionWords(s.html), 0);
  const items: string[] = [];
  for (const k of r.missingKeys) items.push(`[@${k}] is cited but isn't in your reference list.`);
  for (const k of r.uncitedKeys) items.push(`${k} is in your reference list but never cited in the text.`);
  if (r.missingKeys.length) return check("citations", "fail", `${r.missingKeys.length} citation${r.missingKeys.length === 1 ? "" : "s"} point to no reference.`, items);
  if (doc.references.length === 0) {
    return words > 300 ? check("citations", "warn", "The paper cites no sources yet. Academic writing needs evidence from the literature.") : check("citations", "info", "No references yet.");
  }
  if (r.uncitedKeys.length) return check("citations", "warn", `${r.uncitedKeys.length} reference${r.uncitedKeys.length === 1 ? " is" : "s are"} never cited.`, items);
  return check("citations", "pass", `All ${r.citedKeys.length} cited source${r.citedKeys.length === 1 ? "" : "s"} are in the reference list, and every reference is cited.`);
}

export function referencesRealCheck(refs: StoredReference[], status: Map<string, ReferenceStatus>): HealthCheck {
  if (!refs.length) return check("references_real", "info", "No references to check.");
  const notFound: string[] = [];
  const unverifiable: string[] = [];
  let found = 0;
  let errors = 0;
  for (const r of refs) {
    const s = status.get(r.key);
    if (r.data.doi) {
      if (s?.doiStatus === "found") found++;
      else if (s?.doiStatus === "not_found") notFound.push(`${r.key}: DOI ${r.data.doi} isn't registered with Crossref. Check it was copied correctly and that the source is real.`);
      else errors++;
    } else if (r.data.type === "article" || r.data.type === "conference") {
      unverifiable.push(`${r.key}: no DOI, so it can't be checked automatically. Add its DOI if it has one.`);
    }
  }
  const items = [...notFound, ...unverifiable];
  if (errors) items.push(`${errors} DOI${errors === 1 ? "" : "s"} couldn't be checked right now (Crossref didn't answer). Run the report again later.`);
  if (notFound.length) return check("references_real", "fail", `${notFound.length} DOI${notFound.length === 1 ? " was" : "s were"} not found. A reference that can't be found may be mistyped or invented.`, items);
  if (unverifiable.length || errors) return check("references_real", "warn", `${found} reference${found === 1 ? "" : "s"} confirmed by DOI; the rest couldn't be checked.`, items);
  return check("references_real", "pass", `All ${found} DOI${found === 1 ? "" : "s"} were found in Crossref.`);
}

export function retractionsCheck(refs: StoredReference[], status: Map<string, ReferenceStatus>): HealthCheck {
  const retracted = refs.filter((r) => status.get(r.key)?.retracted);
  if (retracted.length) {
    return check("retractions", "fail", `${retracted.length} cited source${retracted.length === 1 ? " has" : "s have"} been retracted. Don't rely on retracted findings; if you discuss one, say it was retracted.`, retracted.map((r) => `${r.key}: "${r.data.title}"`));
  }
  const checked = refs.filter((r) => r.data.doi && status.get(r.key)?.doiStatus === "found").length;
  return checked ? check("retractions", "pass", `None of the ${checked} references checked by DOI is marked as retracted in Crossref.`) : check("retractions", "info", "No references with a DOI to check.");
}

const NEEDED: Record<string, (keyof StoredReference["data"])[]> = {
  article: ["container", "year"],
  book: ["publisher", "year"],
  chapter: ["container", "publisher", "year"],
  conference: ["container", "year"],
  thesis: ["publisher", "year"],
  report: ["publisher", "year"],
  web: ["url"],
};

const FIELD_NAMES: Record<string, string> = { container: "journal / book / website name", year: "year", publisher: "publisher or institution", url: "web address", volume: "volume" };

export function referenceFormatCheck(doc: PaperDoc): HealthCheck {
  const items: string[] = [];
  for (const r of doc.references) {
    const missing = (NEEDED[r.data.type] ?? []).filter((f) => !r.data[f]);
    if (!r.data.authors.length) missing.unshift("authors" as never);
    if (missing.length) items.push(`${r.key} (${REF_TYPE_LABELS[r.data.type]}): add the ${missing.map((m) => FIELD_NAMES[m] ?? m).join(", ")}.`);
  }
  const style = doc.citationStyle.toUpperCase();
  if (!doc.references.length) return check("reference_format", "info", "No references yet.");
  if (items.length) return check("reference_format", "warn", `${items.length} reference${items.length === 1 ? " is" : "s are"} missing details the ${style} style needs.`, items);
  return check("reference_format", "pass", `Every reference has what ${style} needs; the list is formatted ${isNumericStyle(doc.citationStyle) ? "and numbered in citation order" : "and sorted"} automatically.`);
}

export function structureCheck(doc: PaperDoc, template: PaperTemplate): HealthCheck {
  const fails: string[] = [];
  const warns: string[] = [];
  const titleWords = countWords(doc.title);
  if (!doc.title.trim()) fails.push("Add a title.");
  else if (titleWords > 25) warns.push(`The title is ${titleWords} words; aim for 25 or fewer.`);
  const abstractWords = countWords(doc.abstract);
  if (!abstractWords) fails.push("Write the abstract.");
  else if (abstractWords > template.abstractMaxWords) warns.push(`The abstract is ${abstractWords} words; the limit is ${template.abstractMaxWords}.`);
  if (doc.keywords.length < template.keywordsMin) warns.push(`Add at least ${template.keywordsMin} keywords (you have ${doc.keywords.length}).`);
  if (doc.keywords.length > template.keywordsMax) warns.push(`Use at most ${template.keywordsMax} keywords (you have ${doc.keywords.length}).`);
  for (const def of template.sections) {
    const sec = doc.sections.find((s) => s.id === def.id);
    const words = sec ? sectionWords(sec.html) : 0;
    if (def.required && words === 0) fails.push(`"${def.heading}" is empty.`);
    else if (words > 0 && def.minWords && words < def.minWords) warns.push(`"${def.heading}" is ${words} words; around ${def.minWords} or more is usual.`);
    else if (def.maxWords && words > def.maxWords) warns.push(`"${def.heading}" is ${words} words; keep it under ${def.maxWords}.`);
  }
  const items = [...fails, ...warns];
  if (fails.length) return check("structure", "fail", `${fails.length} required part${fails.length === 1 ? " is" : "s are"} missing.`, items);
  if (warns.length) return check("structure", "warn", "Every required part is there; some lengths are outside the usual range.", items);
  return check("structure", "pass", `All ${template.sections.length} sections, the abstract and keywords are within the ${template.name} limits.`);
}

export function figuresCheck(doc: PaperDoc): HealthCheck {
  if (!doc.figures.length) {
    const refs = referencedFigureLabels(doc.sections);
    return refs.length ? check("figures", "fail", "The text refers to figures that don't exist.", refs.map((l) => `[fig:${l}] has no figure.`)) : check("figures", "info", "No figures or tables.");
  }
  const fails: string[] = [];
  const warns: string[] = [];
  const placed = placedFigureLabels(doc.sections);
  const referenced = referencedFigureLabels(doc.sections);
  const labels = new Set(doc.figures.map((f) => f.label));
  for (const f of doc.figures) {
    const name = `${f.kind === "table" ? "Table" : "Figure"} "${f.label}"`;
    if (!f.caption.trim()) fails.push(`${name} has no caption.`);
    if (f.kind === "figure" && !f.imageUrl) fails.push(`${name} has no image.`);
    if (f.kind === "table" && !(f.rows && f.rows.length > 1)) fails.push(`${name} has no rows.`);
    if (!placed.includes(f.label)) warns.push(`${name} isn't placed in the text ([[${f.kind === "table" ? "tab" : "fig"}:${f.label}]]); it will print at the end.`);
    if (!referenced.includes(f.label)) warns.push(`${name} is never referred to in the text. Tell the reader what it shows ([${f.kind === "table" ? "tab" : "fig"}:${f.label}]).`);
  }
  for (const l of referenced) if (!labels.has(l)) fails.push(`The text refers to "${l}", which doesn't exist.`);
  const items = [...fails, ...warns];
  if (fails.length) return check("figures", "fail", `${fails.length} problem${fails.length === 1 ? "" : "s"} with figures or tables.`, items);
  if (warns.length) return check("figures", "warn", "Figures and tables are complete; some aren't placed or referred to.", items);
  return check("figures", "pass", `${doc.figures.length} figure${doc.figures.length === 1 ? "" : "s"}/table${doc.figures.length === 1 ? "" : "s"}, all captioned, placed and referred to.`);
}

export function statementsCheck(doc: PaperDoc, template: PaperTemplate): HealthCheck {
  if (!template.statements.length) return check("statements", "info", `The ${template.name} template needs no declarations.`);
  const text = proseOf(doc.sections.map((s) => `${s.heading}\n${htmlToText(s.html)}`).join("\n"));
  const missing = template.statements.filter((id) => !STATEMENT_PATTERNS[id].test(text));
  if (missing.length) {
    return check("statements", "warn", `Add ${missing.length === 1 ? "a statement" : "statements"} on ${missing.map((m) => STATEMENT_LABELS[m].toLowerCase()).join(", ")}.`, missing.map((m) => `${STATEMENT_LABELS[m]}: not found. If it doesn't apply, say "Not applicable".`));
  }
  return check("statements", "pass", `Found: ${template.statements.map((m) => STATEMENT_LABELS[m].toLowerCase()).join(", ")}.`);
}

export function originalityCheck(status: string, score: number | null): HealthCheck {
  if (status === "pending") return check("originality", "pending", "Copyleaks is comparing your paper with published work and the web. This usually takes a minute or two.");
  if (status === "failed") return check("originality", "info", "The originality scan didn't finish. Run the report again.");
  if (status === "unavailable" || score === null) return check("originality", "info", "The originality scan isn't available right now.");
  const summary = `${score}% of the text matches other sources. Quotes and the reference list count too, so look at what matched rather than the number alone.`;
  if (score >= 40) return check("originality", "fail", summary, ["Rewrite matched passages in your own words, or quote them and cite the source."]);
  if (score >= 20) return check("originality", "warn", summary, ["Check that every matched passage is quoted or paraphrased and cited."]);
  return check("originality", "pass", summary);
}

export function aiTextCheck(percent: number | null): HealthCheck {
  if (percent === null) return check("ai_text", "info", "The AI-text signal isn't available for this report.");
  return check(
    "ai_text",
    "info",
    `The detector estimates ${percent}% of the text reads as AI-generated. Detectors are often wrong, especially for non-native English writers and formulaic sections: this is only a signal for your supervisor to talk through with you, never a finding of misconduct.`,
  );
}

// ---------------------------------------------------------------------------
// Readiness
// ---------------------------------------------------------------------------

const WEIGHT: Partial<Record<HealthCheckId, number>> = {
  originality: 1.5,
  citations: 1.3,
  references_real: 1.3,
  retractions: 1.2,
  structure: 1.3,
  claims: 1,
  methods: 1,
  figures: 0.8,
  statements: 0.8,
  reference_format: 0.6,
  peer_review: 1,
  rubric: 1,
};

/**
 * 0-100 from the checks: each failure takes off 12 points and each warning 4, weighted by how much the check matters.
 * The AI-text signal never counts.
 */
export function readinessScore(checks: HealthCheck[]): number {
  let score = 100;
  for (const c of checks) {
    if (c.id === "ai_text" || c.id === "readiness") continue;
    const w = WEIGHT[c.id] ?? 1;
    if (c.status === "fail") score -= 12 * w;
    else if (c.status === "warn") score -= 4 * w;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function readinessCheck(score: number): HealthCheck {
  const items = ["The score counts failures and warnings in the other checks. It never counts the AI-text signal."];
  if (score >= 85) return check("readiness", "pass", `${score}/100: ready for your supervisor or for publishing.`, items);
  if (score >= 60) return check("readiness", "warn", `${score}/100: nearly there. Fix the failures first, then the warnings.`, items);
  return check("readiness", "fail", `${score}/100: needs more work before it goes out.`, items);
}

/** Every check that runs without AI or the network, in report order, with pending placeholders for the rest. */
export function localChecks(doc: PaperDoc, template: PaperTemplate, refStatus: Map<string, ReferenceStatus>): HealthCheck[] {
  return [
    citationsCheck(doc),
    referencesRealCheck(doc.references, refStatus),
    retractionsCheck(doc.references, refStatus),
    referenceFormatCheck(doc),
    structureCheck(doc, template),
    figuresCheck(doc),
    statementsCheck(doc, template),
  ];
}

/** Put checks in report order. */
export function orderChecks(checks: HealthCheck[]): HealthCheck[] {
  const order: string[] = HEALTH_CHECKS.map((c) => c.id);
  return [...checks].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
