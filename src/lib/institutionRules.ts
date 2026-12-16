/**
 * Lens Academic institutions: the rules that need no database, shared by the server, the Institution Console and the
 * tests. See docs/Lens_Academic_Process_and_Dashboard_Plan.pdf. Client-safe.
 */

import { emailDomainOf, isPublicMailDomain, isUnderDomain, normalizeDomain } from "@/lib/academicRequest";

export const INSTITUTION_ROLES = ["owner", "admin", "editor", "lecturer", "staff", "student"] as const;
export type InstitutionRoleName = (typeof INSTITUTION_ROLES)[number];

export const ROLE_LABELS: Record<InstitutionRoleName, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  lecturer: "Lecturer",
  staff: "Staff",
  student: "Student",
};

export const ROLE_HELP: Record<InstitutionRoleName, string> = {
  owner: "Everything, including the plan and billing. Can add other admins.",
  admin: "Members, departments, rules and the profile page; sees all analytics.",
  editor: "Reviews and approves articles for their department before Lens's checks.",
  lecturer: "Supervises student research: students can request them as a supervisor and chat with them once accepted.",
  staff: "Reads the Lens Academic feed, writes and submits.",
  student: "Reads, writes and submits; follows the student rule (e.g. supervisor approval).",
};

export function isInstitutionRole(value: unknown): value is InstitutionRoleName {
  return typeof value === "string" && (INSTITUTION_ROLES as readonly string[]).includes(value);
}

/** What someone may do in the Institution Console. */
export type InstitutionAbility =
  | "view_console"
  | "manage_members"
  | "manage_admins"
  | "manage_departments"
  | "manage_rules"
  | "manage_profile"
  | "manage_domains"
  | "view_analytics"
  | "manage_plan"
  | "review"
  | "support";

const ABILITIES: Record<InstitutionRoleName, readonly InstitutionAbility[]> = {
  owner: ["view_console", "manage_members", "manage_admins", "manage_departments", "manage_rules", "manage_profile", "manage_domains", "view_analytics", "manage_plan", "review", "support"],
  admin: ["view_console", "manage_members", "manage_departments", "manage_rules", "manage_profile", "manage_domains", "view_analytics", "review", "support"],
  editor: ["view_console", "review"],
  lecturer: [],
  staff: [],
  student: [],
};

/** Who students can find and request as a supervisor: lecturers. */
export function isLecturer(role: InstitutionRoleName): boolean {
  return role === "lecturer";
}

export function roleCan(role: InstitutionRoleName, ability: InstitutionAbility): boolean {
  return ABILITIES[role].includes(ability);
}

/**
 * Whether `actor` may give `target` the role `next` (or remove them when next is null). Admins manage editors, staff
 * and students; only an owner touches owners and admins. Nobody changes their own role (an owner can't strand the
 * institution by demoting themselves; another owner has to do it).
 */
export function canChangeRole(
  actor: { userId: string; role: InstitutionRoleName },
  target: { userId: string; role: InstitutionRoleName },
  next: InstitutionRoleName | null,
): boolean {
  if (actor.userId === target.userId) return false;
  if (!roleCan(actor.role, "manage_members")) return false;
  const senior = (r: InstitutionRoleName | null) => r === "owner" || r === "admin";
  if ((senior(target.role) || senior(next)) && !roleCan(actor.role, "manage_admins")) return false;
  return true;
}

/** Whether an article by an author with this role goes to the university's own review first (plan section 3). */
export function needsInstitutionReview(
  role: InstitutionRoleName,
  rules: { studentsNeedApproval: boolean; staffNeedApproval: boolean },
): boolean {
  if (role === "student") return rules.studentsNeedApproval;
  if (role === "staff" || role === "lecturer") return rules.staffNeedApproval;
  return false; // owners, admins and editors sign off their own work
}

/**
 * Whether `reviewer` may decide on an article from `author` in `departmentId`. Owners and admins review everything;
 * an editor reviews their own department (or everything when they have none); nobody reviews their own article.
 */
export function canReviewArticle(
  reviewer: { userId: string; role: InstitutionRoleName; departmentId: string | null },
  article: { authorId: string; departmentId: string | null },
): boolean {
  if (reviewer.userId === article.authorId) return false;
  if (!roleCan(reviewer.role, "review")) return false;
  if (reviewer.role !== "editor") return true;
  return reviewer.departmentId === null || reviewer.departmentId === article.departmentId;
}

// ── Domains ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Shared second-level suffixes ("edu.au", "ac.uk", "co.nz"): nobody may claim one, or they'd claim a whole country's universities. */
const SHARED_SUFFIX = /^(?:edu|ac|com|org|net|gov|co|sch|uni|res|govt|mil|nic)\.[a-z]{2}$/;

/** A domain an institution may claim: a real hostname, not a free mail provider or a shared suffix. Lowercase, or null. */
export function claimableDomain(raw: string): string | null {
  const domain = normalizeDomain(raw);
  if (!domain || isPublicMailDomain(domain) || SHARED_SUFFIX.test(domain)) return null;
  return domain;
}

/**
 * Whether a signed-in person's (portal-verified) email proves control of `domain`: only an address exactly on it
 * does. An address on a subdomain doesn't prove the parent, and one on the parent doesn't prove a subdomain.
 */
export function emailProvesDomain(email: string, domain: string): boolean {
  return emailDomainOf(email) === domain;
}

/** A subdomain of a domain the institution already verified is verified with it (student.uni.edu.au under uni.edu.au). */
export function coveredByVerified(domain: string, verified: string[]): boolean {
  return verified.some((v) => domain !== v && isUnderDomain(domain, v));
}

/** The TXT record value that proves control of a domain by DNS. */
export function dnsRecordValue(token: string): string {
  return `myhitch-lens-verification=${token}`;
}

/** Whether any TXT record (each given as its joined chunks) holds the expected value. */
export function dnsRecordsMatch(records: string[][], token: string): boolean {
  const want = dnsRecordValue(token);
  return records.some((chunks) => chunks.join("").trim() === want);
}

/**
 * The domain an email belongs to among `domains`: the most specific one it sits on or under (staff.uni.edu.au beats
 * uni.edu.au). Null when it is on none of them.
 */
export function matchDomain<T extends { domain: string }>(email: string, domains: T[]): T | null {
  const own = emailDomainOf(email);
  if (!own) return null;
  let best: T | null = null;
  for (const d of domains) {
    if (isUnderDomain(own, d.domain) && (!best || d.domain.length > best.domain.length)) best = d;
  }
  return best;
}

/** "a@staff.uni.edu.au" -> ["staff.uni.edu.au", "uni.edu.au", "edu.au"]: every domain the address sits under. */
export function domainsAbove(email: string): string[] {
  const domain = emailDomainOf(email);
  if (!domain) return [];
  const parts = domain.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

/** URL-safe slug for the public profile page. */
export function slugify(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return base || "institution";
}

// ── Plans and quotas (placeholders for the team to decide: plan section 5) ──────────────────────────────────────────

export const INSTITUTION_PLANS = ["pilot", "department", "institution", "consortium"] as const;
export type InstitutionPlanName = (typeof INSTITUTION_PLANS)[number];

export interface PlanLimits {
  label: string;
  summary: string;
  /** null = no limit */
  members: number | null;
  departments: number | null;
  submissionsPerMonth: number | null;
  scansPerMonth: number | null;
  /** The free pilot runs for a fixed time; paid plans renew yearly. */
  months: number;
  analyticsExport: boolean;
  profilePage: boolean;
  support: "help_centre" | "tickets" | "account_manager";
}

export const PLAN_LIMITS: Record<InstitutionPlanName, PlanLimits> = {
  pilot: {
    label: "Pilot",
    summary: "Free for 3 months: one department, up to 50 members, a small monthly scan quota.",
    members: 50,
    departments: 1,
    submissionsPerMonth: 20,
    scansPerMonth: 20,
    months: 3,
    analyticsExport: false,
    profilePage: true,
    support: "help_centre",
  },
  department: {
    label: "Department",
    summary: "A faculty or school: one department, more members and scans, ticket support.",
    members: 300,
    departments: 1,
    submissionsPerMonth: 100,
    scansPerMonth: 100,
    months: 12,
    analyticsExport: false,
    profilePage: true,
    support: "tickets",
  },
  institution: {
    label: "Institution",
    summary: "A whole university: all departments, profile page, analytics export, an account manager.",
    members: 5000,
    departments: null,
    submissionsPerMonth: 500,
    scansPerMonth: 500,
    months: 12,
    analyticsExport: true,
    profilePage: true,
    support: "account_manager",
  },
  consortium: {
    label: "Consortium",
    summary: "Several institutions under one agreement, shared reporting, single sign-on.",
    members: null,
    departments: null,
    submissionsPerMonth: 2000,
    scansPerMonth: 2000,
    months: 12,
    analyticsExport: true,
    profilePage: true,
    support: "account_manager",
  },
};

export function isInstitutionPlan(value: unknown): value is InstitutionPlanName {
  return typeof value === "string" && (INSTITUTION_PLANS as readonly string[]).includes(value);
}

/** Share of a quota alerts go out at. */
export const QUOTA_ALERT_PERCENT = 80;

export interface QuotaState {
  used: number;
  limit: number | null;
  /** 0-100+, null with no limit */
  percent: number | null;
  /** at or past QUOTA_ALERT_PERCENT */
  near: boolean;
  /** nothing left */
  full: boolean;
}

export function quotaState(used: number, limit: number | null): QuotaState {
  if (limit === null) return { used, limit, percent: null, near: false, full: false };
  const percent = limit === 0 ? 100 : Math.round((used / limit) * 100);
  return { used, limit, percent, near: percent >= QUOTA_ALERT_PERCENT, full: used >= limit };
}

/** "2026-12": the calendar month quotas are counted in (UTC). */
export function monthKey(at: Date): string {
  return at.toISOString().slice(0, 7);
}

export function monthStart(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

/** The end of a plan that starts at `from` and runs `months` calendar months. */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

// ── Trust levels (plan section 3) ───────────────────────────────────────────────────────────────────────────────────

export const TRUST_LEVELS = ["new", "trusted", "partner"] as const;
export type TrustLevelName = (typeof TRUST_LEVELS)[number];

export function isTrustLevel(value: unknown): value is TrustLevelName {
  return typeof value === "string" && (TRUST_LEVELS as readonly string[]).includes(value);
}

/** Trusted institutions: MYHitch editorial fully reviews one article in this many. */
export const SPOT_CHECK_EVERY = 5;

/** Articles a new institution must publish with no serious problems before NexBoard is told it is ready for Trusted. */
export const TRUSTED_AFTER_CLEAN_ARTICLES = 10;

export type MyhitchReview = "full" | "skipped" | "audit";

/**
 * How much MYHitch editorial reviews an article whose automatic checks passed. `sequence` is the article's place
 * (1-based) among the institution's articles that passed checks; every SPOT_CHECK_EVERY-th one of a trusted
 * institution is fully reviewed, starting with the first.
 */
export function myhitchReviewFor(trust: TrustLevelName, sequence: number): MyhitchReview {
  if (trust === "new") return "full";
  if (trust === "partner") return "audit";
  return (sequence - 1) % SPOT_CHECK_EVERY === 0 ? "full" : "skipped";
}

export const STATUS_LABELS: Record<"pending_owner" | "active" | "suspended" | "revoked", string> = {
  pending_owner: "Waiting for the owner",
  active: "Active",
  suspended: "Suspended",
  revoked: "Revoked",
};

/** Whether people can still join and publish. */
export function institutionOpen(status: string): boolean {
  return status === "active";
}

/** Whether members can still read the Lens Academic feed. */
export function institutionReadable(status: string): boolean {
  return status === "active" || status === "suspended" || status === "pending_owner";
}

// ── Single sign-on ───────────────────────────────────────────────────────────────────────────────────────────────

/** An Auth0 connection name, as NexBoard may set it on an institution and as Lens login forwards it to the portal. */
export function isSsoConnection(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{1,127}$/.test(v);
}

// ── Student sign-in ──────────────────────────────────────────────────────────────────────────────────────────────

/** The levels of study a student may pick on the first-sign-in welcome. */
export const STUDY_LEVELS = ["Undergraduate", "Honours", "Masters", "PhD", "Other"] as const;
export type StudyLevel = (typeof STUDY_LEVELS)[number];

export function isStudyLevel(v: unknown): v is StudyLevel {
  return typeof v === "string" && (STUDY_LEVELS as readonly string[]).includes(v);
}

/** What the student sign-in step tells someone about the email they typed, before they sign in. */
export type StudentEmailMatch =
  | { kind: "invalid" }
  /** A free mail provider: it only works with an invitation, which this step never reveals. */
  | { kind: "personal" }
  /** No open institution has this domain. */
  | { kind: "none" }
  /** The institution's access is paused. */
  | { kind: "paused"; name: string }
  /** A staff domain: staff sign in the normal way. */
  | { kind: "staff"; name: string }
  | { kind: "student"; name: string; slug: string; connection: string | null };

export interface SignInDomain {
  domain: string;
  studentDomain: boolean;
  institution: { name: string; slug: string; status: string; ssoConnection: string | null };
}

/**
 * Classify an email for the student sign-in step, from the verified domains it sits under. Says only what a
 * university's public profile already says (whether a domain is a Lens Academic university's); never whether an
 * account or an invitation exists for the address.
 */
export function classifyStudentEmail(email: string, domains: SignInDomain[]): StudentEmailMatch {
  const domain = emailDomainOf(email);
  if (!domain) return { kind: "invalid" };
  if (isPublicMailDomain(domain)) return { kind: "personal" };
  const open = domains.filter((d) => d.institution.status === "active" || d.institution.status === "suspended");
  const match = matchDomain(email, open);
  if (!match) return { kind: "none" };
  const inst = match.institution;
  if (inst.status !== "active") return { kind: "paused", name: inst.name };
  if (!match.studentDomain) return { kind: "staff", name: inst.name };
  return { kind: "student", name: inst.name, slug: inst.slug, connection: isSsoConnection(inst.ssoConnection) ? inst.ssoConnection : null };
}

/**
 * Emails pasted or uploaded (a CSV) for bulk student invites: split on commas, semicolons, tabs, spaces and new
 * lines, quotes stripped, lowercase, de-duplicated, at most `max`. Cells that look like an address but aren't one
 * come back in `invalid`; other cells (names, headers) are ignored.
 */
export function parseEmailList(text: string, max = 200): { emails: string[]; invalid: string[]; extra: number } {
  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  let extra = 0;
  for (const cell of text.slice(0, 200_000).split(/[\s,;]+/)) {
    const v = cell.replace(/^["'<(]+|[">)']+$/g, "").trim().toLowerCase();
    if (!v.includes("@")) continue;
    if (!/^[^\s@]{1,64}@[^\s@]{4,253}$/.test(v) || !emailDomainOf(v)) {
      if (invalid.length < 20) invalid.push(v.slice(0, 80));
      continue;
    }
    if (seen.has(v)) continue;
    seen.add(v);
    if (emails.length < max) emails.push(v);
    else extra++;
  }
  return { emails, invalid, extra };
}

// ── Console pages ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The Institution Console's pages and who may open them (the console tabs and the sidebar's Institution menu). */
export interface ConsoleTab {
  href: string;
  label: string;
  ability: InstitutionAbility;
}

export const CONSOLE_TABS: ConsoleTab[] = [
  { href: "/institution", label: "Overview", ability: "view_console" },
  { href: "/institution/review", label: "Review queue", ability: "review" },
  { href: "/institution/members", label: "Members", ability: "manage_members" },
  { href: "/institution/supervision", label: "Supervision", ability: "manage_members" },
  { href: "/institution/departments", label: "Departments", ability: "manage_departments" },
  { href: "/institution/domains", label: "Domains", ability: "manage_domains" },
  { href: "/institution/rules", label: "Publishing rules", ability: "manage_rules" },
  { href: "/institution/profile", label: "Profile page", ability: "manage_profile" },
  { href: "/institution/students", label: "Students", ability: "view_analytics" },
  { href: "/institution/analytics", label: "Analytics", ability: "view_analytics" },
  { href: "/institution/plan", label: "Plan & billing", ability: "view_analytics" },
  { href: "/institution/support", label: "Help & support", ability: "support" },
];

/** The console pages a role may open; with no membership yet (an invitation only), just the overview. */
export function consoleTabsFor(role: InstitutionRoleName | null): ConsoleTab[] {
  const tabs = role ? CONSOLE_TABS.filter((t) => roleCan(role, t.ability)) : [];
  return tabs.length ? tabs : CONSOLE_TABS.slice(0, 1);
}
