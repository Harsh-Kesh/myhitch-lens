/**
 * The student dashboard's plain rules: where a paper is on its way to publication, the one next step to show, the
 * guide that helps with the weakest health check, and how complete the portfolio is. No database here, so the
 * rules are unit-tested (research.test.ts) and shared by server and client code.
 */

/** A paper's place on the way from first draft to published. */
export type PaperStage =
  | "draft"
  | "returned"
  | "with_supervisor"
  | "approved"
  | "submitting"
  | "university_review"
  | "lens_review"
  | "changes"
  | "published"
  | "rejected";

export const STAGE_LABEL: Record<PaperStage, string> = {
  draft: "Writing",
  returned: "Returned by supervisor",
  with_supervisor: "With supervisor",
  approved: "Approved by supervisor",
  submitting: "Submission not finished",
  university_review: "University review",
  lens_review: "Lens checks",
  changes: "Changes requested",
  published: "Published",
  rejected: "Not accepted",
};

export type StageTone = "good" | "warn" | "bad" | "info" | "muted";

export const STAGE_TONE: Record<PaperStage, StageTone> = {
  draft: "muted",
  returned: "bad",
  with_supervisor: "warn",
  approved: "good",
  submitting: "warn",
  university_review: "info",
  lens_review: "info",
  changes: "bad",
  published: "good",
  rejected: "bad",
};

/** The five steps the dashboard draws as a progress line. */
export const STAGE_STEPS = ["Write", "Supervisor", "University", "Lens checks", "Published"] as const;

export function stageStep(stage: PaperStage): number {
  switch (stage) {
    case "draft":
    case "returned":
      return 0;
    case "with_supervisor":
      return 1;
    case "approved":
    case "submitting":
    case "university_review":
    case "changes":
      return 2;
    case "lens_review":
      return 3;
    case "published":
    case "rejected":
      return 4;
  }
}

/**
 * Where the paper stands. `paperStatus` is the Studio's (draft | in_review | approved | sent); once it is sent, the
 * article's status takes over. `returned`: the supervisor's latest decision sent it back for changes.
 */
export function stageOf(paperStatus: string, articleStatus: string | null, returned: boolean): PaperStage {
  if (paperStatus === "sent" && articleStatus) {
    switch (articleStatus) {
      case "draft":
        return "submitting";
      case "institution_review":
        return "university_review";
      case "changes_requested":
        return "changes";
      case "published":
      case "archived":
        return "published";
      case "rejected":
        return "rejected";
      default:
        return "lens_review"; // in_review, approved, scheduled, pending_exchange
    }
  }
  if (paperStatus === "in_review") return "with_supervisor";
  if (paperStatus === "approved") return "approved";
  return returned ? "returned" : "draft";
}

export type WorkspaceTab = "write" | "references" | "health" | "feedback" | "people" | "integrity" | "publish";

export interface NextStepInput {
  stage: PaperStage;
  words: number;
  /** Headings of required sections that are still empty, in the template's order. */
  emptyRequired: string[];
  references: number;
  /** Open comments and suggested edits from others. */
  openFeedback: number;
  hasSupervisor: boolean;
  hasDeclaration: boolean;
  /** Latest health report score, null when none was run since the last change. */
  freshScore: number | null;
}

export interface NextStep {
  label: string;
  detail: string;
  tab: WorkspaceTab;
  /** false for the Studio side of a sent paper: the next step is in the article, under My articles. */
  inStudio: boolean;
}

/** The single most useful thing to do next on a paper. */
export function nextStepFor(p: NextStepInput): NextStep {
  switch (p.stage) {
    case "returned":
      return { label: "Make your supervisor's changes", detail: "Read the feedback, make the changes, then send it back.", tab: "feedback", inStudio: true };
    case "with_supervisor":
      return { label: "Waiting for your supervisor", detail: "You'll get a notice when they approve it or send it back.", tab: "feedback", inStudio: true };
    case "approved":
      return { label: "Send it to publishing", detail: "Your supervisor approved it. It goes to your university's review next.", tab: "publish", inStudio: true };
    case "submitting":
      return { label: "Finish your submission", detail: "The article was made but not submitted yet.", tab: "publish", inStudio: false };
    case "university_review":
      return { label: "With your university's reviewers", detail: "Your university checks it before Lens does.", tab: "publish", inStudio: true };
    case "lens_review":
      return { label: "In Lens's checks", detail: "Originality and editorial checks are running.", tab: "publish", inStudio: true };
    case "changes":
      return { label: "Changes requested", detail: "Open the article, make the changes and resubmit.", tab: "publish", inStudio: false };
    case "published":
      return { label: "Published", detail: "Download your certificate and add it to your CV.", tab: "publish", inStudio: true };
    case "rejected":
      return { label: "Not accepted", detail: "Read the reasons with your supervisor before you try again.", tab: "publish", inStudio: true };
    case "draft":
      break;
  }
  if (p.words === 0) return { label: "Start writing", detail: p.emptyRequired[0] ? `Begin with: ${p.emptyRequired[0]}.` : "Begin with your introduction.", tab: "write", inStudio: true };
  if (p.openFeedback > 0) return { label: "Answer feedback", detail: `${p.openFeedback} open comment${p.openFeedback === 1 ? "" : "s"} or suggested edit${p.openFeedback === 1 ? "" : "s"}.`, tab: "feedback", inStudio: true };
  if (p.emptyRequired.length > 0) return { label: `Write: ${p.emptyRequired[0]}`, detail: `${p.emptyRequired.length} required section${p.emptyRequired.length === 1 ? "" : "s"} still empty.`, tab: "write", inStudio: true };
  if (p.references === 0) return { label: "Add your sources", detail: "Add references by DOI, ISBN or the literature finder.", tab: "references", inStudio: true };
  if (p.freshScore === null) return { label: "Run a health report", detail: "Check citations, structure and statements before your supervisor sees it.", tab: "health", inStudio: true };
  if (p.freshScore < 60) return { label: "Fix the health report issues", detail: `Readiness is ${p.freshScore}. Aim for 80 or more.`, tab: "health", inStudio: true };
  if (!p.hasDeclaration) return { label: "Write your AI use declaration", detail: "Every paper carries one, even when no AI was used.", tab: "integrity", inStudio: true };
  if (!p.hasSupervisor) return { label: "Add your supervisor", detail: "Your supervisor reviews and approves the paper before it is published.", tab: "people", inStudio: true };
  return { label: "Send to your supervisor", detail: "It's ready for their review.", tab: "feedback", inStudio: true };
}

/** Health checks that point to a guide. */
const CHECK_GUIDE: Record<string, string> = {
  citations: "referencing",
  references_real: "referencing",
  retractions: "referencing",
  reference_format: "referencing",
  originality: "referencing",
  structure: "imrad",
  figures: "imrad",
  claims: "literature-review",
  methods: "statistics",
  statements: "ethics",
  ai_text: "using-ai",
  peer_review: "feedback",
  rubric: "feedback",
};

/** The guide for the first failing (else warning) check; a starting guide when there is no report yet. */
export function guideForChecks(checks: { id: string; status: string }[]): string {
  for (const status of ["fail", "warn"]) {
    const hit = checks.find((c) => c.status === status && CHECK_GUIDE[c.id]);
    if (hit) return CHECK_GUIDE[hit.id];
  }
  return checks.length ? "feedback" : "research-question";
}

export interface PortfolioItem {
  label: string;
  done: boolean;
}

/** What makes a portfolio complete, as a checklist. */
export function portfolioChecklist(p: {
  avatarUrl: string | null;
  bio: string | null;
  education: string | null;
  skills: string[];
  orcidId: string | null;
  portfolioPublic: boolean;
  publications: number;
}): PortfolioItem[] {
  return [
    { label: "Profile photo", done: Boolean(p.avatarUrl) },
    { label: "Short bio", done: Boolean(p.bio?.trim()) },
    { label: "Education", done: Boolean(p.education?.trim()) },
    { label: "Skills or expertise", done: p.skills.length > 0 },
    { label: "ORCID iD", done: Boolean(p.orcidId) },
    { label: "A published paper", done: p.publications > 0 },
    { label: "Public portfolio page", done: p.portfolioPublic },
  ];
}

export function percentDone(items: PortfolioItem[]): number {
  return items.length ? Math.round((items.filter((i) => i.done).length / items.length) * 100) : 0;
}
