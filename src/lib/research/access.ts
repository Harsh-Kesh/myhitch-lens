/**
 * Research Studio roles and limits that need no database: who may do what with a paper, the AI allowance shape, the
 * AI features (as they appear in the AI use declaration), and the paper statuses. Client-safe.
 */

export type PaperRole = "owner" | "coauthor" | "supervisor" | "co_supervisor" | "institution" | "peer";

export type PaperAbility =
  | "view"
  | "edit"
  | "comment"
  | "manage_people"
  | "publish"
  | "delete"
  | "run_ai"
  | "run_report"
  | "supervise"
  | "peer_review"
  | "award";

const ABILITIES: Record<PaperRole, readonly PaperAbility[]> = {
  owner: ["view", "edit", "comment", "manage_people", "publish", "delete", "run_ai", "run_report"],
  coauthor: ["view", "edit", "comment", "run_ai", "run_report"],
  supervisor: ["view", "comment", "run_report", "supervise"],
  co_supervisor: ["view", "comment", "run_report", "supervise"],
  // editors, admins and owners of the paper's institution (the cohort view); awards are checked against their role
  institution: ["view", "award"],
  peer: ["view", "peer_review"],
};

export function paperCan(role: PaperRole, ability: PaperAbility): boolean {
  return ABILITIES[role].includes(ability);
}

export function abilitiesOf(role: PaperRole): PaperAbility[] {
  return [...ABILITIES[role]];
}

export const ROLE_NAMES: Record<PaperRole, string> = {
  owner: "Author",
  coauthor: "Co-author",
  supervisor: "Supervisor",
  co_supervisor: "Co-supervisor",
  institution: "Institution reviewer",
  peer: "Peer reviewer",
};

export const MEMBER_ROLES = ["coauthor", "supervisor", "co_supervisor"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export function isMemberRole(v: unknown): v is MemberRole {
  return typeof v === "string" && (MEMBER_ROLES as readonly string[]).includes(v);
}

export const PAPER_STATUSES = ["draft", "in_review", "approved", "sent"] as const;
export type PaperStatus = (typeof PAPER_STATUSES)[number];

export const STATUS_NAMES: Record<string, string> = {
  draft: "Draft",
  in_review: "With supervisor",
  approved: "Approved by supervisor",
  sent: "Sent to publishing",
};

export interface AiAllowance {
  used: number;
  limit: number;
  source: "institution" | "personal";
  label: string;
  /** ISO date the count starts again. */
  resetsAt: string;
}

/** AI uses a month for accounts outside an institution, by plan. */
export function personalAllowance(plan: string): number {
  switch (plan) {
    case "creator":
      return 60;
    case "professional":
      return 150;
    case "business":
      return 300;
    default:
      return 15;
  }
}

/** The AI features, as the AI use declaration names them. */
export const AI_FEATURES: Record<string, string> = {
  topic: "Topic and research question refiner",
  outline: "Outline builder",
  search_terms: "Search term suggestions for the literature finder",
  summarise: "Summary of a source paper",
  explain: "Method or statistics explainer",
  tone: "Academic tone suggestions on selected passages",
  abstract: "Abstract and keyword feedback",
  plain: "Plain-language summary",
  health_report: "Paper health report (AI review, originality and AI-text checks)",
};

export function featureName(id: string): string {
  return AI_FEATURES[id] ?? id;
}

/** The tone tool works on passages, never whole papers. */
export const TONE_MAX_WORDS = 300;
/** Longest pasted text the summariser and explainer take. */
export const SOURCE_MAX_CHARS = 120_000;
