/**
 * Research Studio paper templates. Each lists its sections in order with short writing guidance, and the limits the
 * paper health report checks (words per section, abstract words, keywords). Client-safe.
 */

export interface TemplateSection {
  id: string;
  heading: string;
  /** What belongs here, shown under the heading while the section is empty. */
  guidance: string;
  /** Soft limits; the editor shows the count against them and the health report flags a miss. */
  minWords?: number;
  maxWords?: number;
  /** Must have text before the paper goes to a supervisor or to publishing. */
  required: boolean;
}

export interface PaperTemplate {
  id: string;
  name: string;
  summary: string;
  /** Article.contentType when it is sent to publishing. */
  contentType: string;
  abstractMaxWords: number;
  keywordsMin: number;
  keywordsMax: number;
  sections: TemplateSection[];
  /** Statements the health report looks for (ethics, funding, conflicts, data availability). */
  statements: StatementId[];
}

export type StatementId = "ethics" | "funding" | "conflicts" | "data";

export const STATEMENT_LABELS: Record<StatementId, string> = {
  ethics: "Ethics approval or consent",
  funding: "Funding",
  conflicts: "Conflicts of interest",
  data: "Data availability",
};

/** The words a section heading or text may use for each statement. */
export const STATEMENT_PATTERNS: Record<StatementId, RegExp> = {
  ethics: /\b(ethic(s|al)|human research ethics|irb|institutional review board|informed consent|consent was obtained)\b/i,
  funding: /\b(fund(ed|ing)|grant|financial support|no specific funding|received no funding)\b/i,
  conflicts: /\b(conflicts? of interest|competing interests?|declare no conflict|declares? no competing)\b/i,
  data: /\b(data availability|data are available|data is available|available on request|available from the corresponding author|repository|osf\.io|zenodo|figshare|dryad)\b/i,
};

const s = (id: string, heading: string, guidance: string, required = true, minWords?: number, maxWords?: number): TemplateSection => ({
  id,
  heading,
  guidance,
  required,
  ...(minWords !== undefined ? { minWords } : {}),
  ...(maxWords !== undefined ? { maxWords } : {}),
});

const declarations = s(
  "declarations",
  "Declarations",
  "Ethics approval or consent, funding, conflicts of interest and data availability. Write \"Not applicable\" where one doesn't apply.",
  true,
  20,
  400,
);

export const PAPER_TEMPLATES: PaperTemplate[] = [
  {
    id: "imrad",
    name: "Research paper (IMRaD)",
    summary: "Introduction, Methods, Results and Discussion: the standard shape of an empirical study.",
    contentType: "Research Paper",
    abstractMaxWords: 250,
    keywordsMin: 3,
    keywordsMax: 6,
    statements: ["ethics", "funding", "conflicts", "data"],
    sections: [
      s("introduction", "Introduction", "The problem, what is already known (with citations), the gap, and your research question or aim.", true, 300, 1200),
      s("methods", "Methods", "Design, participants or materials, procedure, measures and how you analysed the data, so someone could repeat it.", true, 300, 1500),
      s("results", "Results", "What you found, in the order of your questions. Report statistics in full (test, value, df, p, effect size). No interpretation yet.", true, 250, 1500),
      s("discussion", "Discussion", "What the results mean, how they compare with earlier work, limitations, and implications.", true, 300, 1500),
      s("conclusion", "Conclusion", "The answer to your question in a few sentences and what should come next.", true, 80, 400),
      declarations,
    ],
  },
  {
    id: "thesis_chapter",
    name: "Thesis chapter",
    summary: "One chapter of a thesis or dissertation, with its own introduction and summary.",
    contentType: "Research Paper",
    abstractMaxWords: 300,
    keywordsMin: 3,
    keywordsMax: 8,
    statements: ["ethics", "data"],
    sections: [
      s("chapter_intro", "Chapter introduction", "Where this chapter sits in the thesis and what it sets out to do.", true, 150, 800),
      s("body", "Main discussion", "The argument, analysis or study of the chapter. Use sub-headings for its parts.", true, 1000, 10000),
      s("chapter_summary", "Chapter summary", "What the chapter showed and how it leads into the next one.", true, 100, 600),
      { ...declarations, required: false },
    ],
  },
  {
    id: "literature_review",
    name: "Literature review",
    summary: "A structured review of what is known on a topic, how you searched, and the gaps.",
    contentType: "Research Paper",
    abstractMaxWords: 250,
    keywordsMin: 3,
    keywordsMax: 6,
    statements: ["funding", "conflicts"],
    sections: [
      s("introduction", "Introduction", "The topic, why a review is needed now, and the review question.", true, 200, 800),
      s("search_method", "Search method", "Databases, search terms, dates, and what you included and excluded (and why).", true, 150, 800),
      s("themes", "Themes in the literature", "Group the studies by theme or approach; compare and critique them rather than summarising one by one.", true, 800, 6000),
      s("gaps", "Gaps and future research", "What is still unknown or contested, and what research would close the gap.", true, 150, 1000),
      s("conclusion", "Conclusion", "The main points of the review in a few sentences.", true, 80, 400),
      { ...declarations, required: false },
    ],
  },
  {
    id: "case_study",
    name: "Case study",
    summary: "One organisation, event or situation examined in depth, with analysis and recommendations.",
    contentType: "Report",
    abstractMaxWords: 200,
    keywordsMin: 3,
    keywordsMax: 6,
    statements: ["ethics", "conflicts"],
    sections: [
      s("background", "Background", "The case: who, what, where and when, and why it matters.", true, 200, 1000),
      s("problem", "Problem or issue", "The specific problem or decision the case is about.", true, 100, 600),
      s("analysis", "Analysis", "Apply theory or frameworks to the case, supported by evidence and citations.", true, 400, 3000),
      s("recommendations", "Recommendations", "What should be done, by whom, and why; note risks and alternatives.", true, 150, 1200),
      s("conclusion", "Conclusion", "What the case teaches more widely.", true, 80, 400),
      { ...declarations, required: false },
    ],
  },
  {
    id: "lab_report",
    name: "Lab report",
    summary: "An experiment written up: aim, method, results, discussion.",
    contentType: "Report",
    abstractMaxWords: 200,
    keywordsMin: 0,
    keywordsMax: 6,
    statements: ["data"],
    sections: [
      s("aim", "Aim and hypothesis", "What the experiment tests and what you expected to find.", true, 40, 300),
      s("introduction", "Introduction", "The theory behind the experiment, with citations.", true, 150, 800),
      s("method", "Method", "Equipment, materials and the procedure, in enough detail to repeat it.", true, 150, 1000),
      s("results", "Results", "Data in tables and figures with captions, and any calculations.", true, 100, 1200),
      s("discussion", "Discussion", "Whether the results support the hypothesis, sources of error, and improvements.", true, 200, 1200),
      s("conclusion", "Conclusion", "The main finding in a few sentences.", true, 40, 300),
    ],
  },
  {
    id: "conference_paper",
    name: "Conference paper",
    summary: "A short paper for a conference: tight, with a clear contribution.",
    contentType: "Research Paper",
    abstractMaxWords: 200,
    keywordsMin: 3,
    keywordsMax: 5,
    statements: ["funding", "conflicts"],
    sections: [
      s("introduction", "Introduction", "The problem and your contribution, stated plainly.", true, 200, 800),
      s("related_work", "Related work", "The closest earlier work and how yours differs.", true, 150, 800),
      s("approach", "Approach", "Your method, model or design.", true, 300, 1500),
      s("evaluation", "Evaluation", "How you tested it and what you found.", true, 300, 1500),
      s("conclusion", "Conclusion and future work", "What you showed and what comes next.", true, 80, 400),
      { ...declarations, required: false },
    ],
  },
  {
    id: "abstract_poster",
    name: "Extended abstract or poster",
    summary: "A one-page summary of a study for a poster session or abstract submission.",
    contentType: "Research Paper",
    abstractMaxWords: 300,
    keywordsMin: 3,
    keywordsMax: 5,
    statements: [],
    sections: [
      s("background", "Background", "The problem and the question, in two or three sentences.", true, 30, 200),
      s("methods", "Methods", "What you did, briefly.", true, 30, 250),
      s("results", "Results", "The key findings, with the main numbers.", true, 30, 250),
      s("conclusions", "Conclusions", "What it means and why it matters.", true, 20, 150),
    ],
  },
  {
    id: "thesis_summary",
    name: "Thesis summary",
    summary: "A short public summary of a completed thesis for the Lens Academic feed.",
    contentType: "Research Paper",
    abstractMaxWords: 300,
    keywordsMin: 3,
    keywordsMax: 8,
    statements: [],
    sections: [
      s("question", "Research question", "What the thesis set out to answer and why it matters.", true, 80, 400),
      s("approach", "Approach", "How the research was done.", true, 80, 500),
      s("findings", "Main findings", "The most important results.", true, 120, 800),
      s("contribution", "Contribution", "What the thesis adds to the field and to practice.", true, 80, 500),
    ],
  },
  {
    id: "industry_article",
    name: "Industry article",
    summary: "Your research written for practitioners: what it means for their work.",
    contentType: "Report",
    abstractMaxWords: 150,
    keywordsMin: 0,
    keywordsMax: 6,
    statements: ["conflicts"],
    sections: [
      s("hook", "Why this matters", "The practical problem readers recognise.", true, 60, 300),
      s("findings", "What the research found", "The findings in plain language, with the evidence.", true, 200, 1200),
      s("practice", "What to do with it", "Concrete actions or changes for practitioners.", true, 120, 800),
      s("caveats", "Limits", "Where the findings may not apply.", false, 0, 300),
    ],
  },
];

export const TEMPLATE_IDS = PAPER_TEMPLATES.map((t) => t.id);

export function templateById(id: string): PaperTemplate {
  return PAPER_TEMPLATES.find((t) => t.id === id) ?? PAPER_TEMPLATES[0];
}

export function isTemplateId(id: unknown): id is string {
  return typeof id === "string" && TEMPLATE_IDS.includes(id);
}

export interface PaperSection {
  id: string;
  heading: string;
  /** HTML from the section editor. Citations, footnotes, maths and figures are text tokens in it (render.ts). */
  html: string;
}

/** The empty sections a new paper of this template starts with. */
export function startingSections(template: PaperTemplate): PaperSection[] {
  return template.sections.map((sec) => ({ id: sec.id, heading: sec.heading, html: "" }));
}
