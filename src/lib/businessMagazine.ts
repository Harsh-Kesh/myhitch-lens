import "server-only";

import type { BusinessPageStatus } from "@/generated/prisma/client";

import { pagesProblems, parsePages, starterDesign, storedPages, type PageDesign } from "@/lib/businessPageDesign";
import { getOrgSeatCapacity, getPlanCode } from "@/lib/entitlements";
import { issueOf, issueOffsetFrom } from "@/lib/magazine";
import { prisma } from "@/lib/prisma";
import { ownStoragePublicPrefix } from "@/lib/storage";

/**
 * The MYHitch Lens Business magazine. Lens builds it itself, one issue a calendar month:
 *  - a Lens Business company designs its own page for the open issue in the Edit Studio (/company/magazine-page);
 *    the owner and the company's editors may edit it, authors only see it;
 *  - it sends the page to MYHitch, and staff approve it or send it back with a note (/magazine/business);
 *  - staff release the issue, and readers see the approved pages as a flipbook (/issues/business).
 * A company has up to MAX_PAGES pages in each issue, sent and approved together. After an issue is released its
 * pages are kept as they were; the company designs new pages for the next issue (it can start from a copy of its
 * last ones).
 */

export type Result<T = object> = { error: string } | ({ ok: true } & T);

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH_RE.test(v);

/** "January 2027" for "2027-01". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return issueOf(new Date(Date.UTC(y, m - 1, 1))).label;
}

/**
 * The issue companies are designing for now: this month's, or once that one is released, the first month after it
 * that is not.
 */
export async function openIssueMonth(now = new Date()): Promise<string> {
  const months = Array.from({ length: 13 }, (_, i) => issueOffsetFrom(now, i).issueId);
  const released = await prisma.businessIssue.findMany({ where: { month: { in: months }, releasedAt: { not: null } }, select: { month: true } });
  const done = new Set(released.map((r) => r.month));
  return months.find((m) => !done.has(m)) ?? months[months.length - 1];
}

async function ensureIssue(month: string) {
  return prisma.businessIssue.upsert({ where: { month }, update: {}, create: { month }, select: { id: true, month: true, releasedAt: true, title: true } });
}

// ---------------------------------------------------------------------------
// Who may do what
// ---------------------------------------------------------------------------

/** An uploaded image Lens itself stored (Supabase Storage, or public/uploads in local development). */
export function isOwnImage(url: string): boolean {
  const prefix = ownStoragePublicPrefix();
  if (prefix && url.startsWith(prefix)) return true;
  return /^\/uploads\/[\w.-]+$/.test(url);
}

export interface StudioAccess {
  orgId: string;
  orgName: string;
  /** The company's owner holds an active Lens Business plan. */
  onBusiness: boolean;
  /** The owner, or a team member the owner gave the magazine page: may open the studio. */
  allowed: boolean;
  /** Allowed and the company is on Lens Business: may change and send the page. */
  canEdit: boolean;
  role: "owner" | "editor" | "author";
}

/** The company [userId] belongs to and what they may do with its magazine page; null when they are in none. */
export async function studioAccess(userId: string): Promise<StudioAccess | null> {
  const m = await prisma.orgMembership.findFirst({
    where: { userId },
    select: { orgId: true, isAdmin: true, orgRole: true, canMagazine: true, org: { select: { name: true } } },
  });
  if (!m) return null;
  const { onBusiness } = await getOrgSeatCapacity(m.orgId);
  const role = m.isAdmin || m.orgRole === "owner" ? "owner" : m.orgRole === "editor" ? "editor" : "author";
  const allowed = role === "owner" || m.canMagazine;
  return { orgId: m.orgId, orgName: m.org.name, onBusiness, allowed, canEdit: onBusiness && allowed, role };
}

// ---------------------------------------------------------------------------
// The company's side (Edit Studio)
// ---------------------------------------------------------------------------

export interface StudioPage {
  month: string;
  label: string;
  status: BusinessPageStatus | "new";
  /** The company's pages in this issue (1 to MAX_PAGES), in order. */
  pages: PageDesign[];
  reviewNote: string | null;
  updatedAt: string | null;
  submittedAt: string | null;
}

export interface StudioState {
  access: StudioAccess;
  page: StudioPage;
  /** The company's earlier pages, newest first (released issues and any not yet released). */
  history: { month: string; label: string; status: BusinessPageStatus; released: boolean }[];
  /** The most recent earlier pages, to start the new issue from. */
  lastPages: PageDesign[] | null;
}

export const readPages = (raw: unknown) => parsePages(raw, isOwnImage);

export async function getStudioState(userId: string): Promise<StudioState | null> {
  const access = await studioAccess(userId);
  if (!access) return null;
  const month = await openIssueMonth();
  const [current, earlier] = await Promise.all([
    prisma.businessMagazinePage.findFirst({ where: { orgId: access.orgId, issue: { month } } }),
    prisma.businessMagazinePage.findMany({
      where: { orgId: access.orgId, issue: { month: { not: month } } },
      orderBy: { issue: { month: "desc" } },
      take: 24,
      select: { status: true, design: true, issue: { select: { month: true, releasedAt: true } } },
    }),
  ]);
  return {
    access,
    page: {
      month,
      label: monthLabel(month),
      status: current?.status ?? "new",
      pages: current ? readPages(current.design) : [starterDesign(access.orgName)],
      reviewNote: current?.reviewNote ?? null,
      updatedAt: current?.updatedAt.toISOString() ?? null,
      submittedAt: current?.submittedAt?.toISOString() ?? null,
    },
    history: earlier.map((p) => ({ month: p.issue.month, label: monthLabel(p.issue.month), status: p.status, released: !!p.issue.releasedAt })),
    lastPages: earlier[0] ? readPages(earlier[0].design) : null,
  };
}

/** A company's pages for one issue as the Submit section lists them, once they have been sent to MYHitch. */
export interface SentMagazinePage {
  id: string;
  month: string;
  label: string;
  orgName: string;
  /** How many pages the company has in this issue. */
  pageCount: number;
  /**
   * submitted: waiting for MYHitch. changes_requested: sent back with [reviewNote]. approved: in the issue when it is
   * released ([released]). draft: sent before but changed since, so it has to be sent again.
   */
  status: BusinessPageStatus;
  released: boolean;
  sentAt: string | null;
  reviewNote: string | null;
  /** The open issue's pages can still be changed in the studio. */
  editable: boolean;
}

/**
 * Everything the user's company has sent to MYHitch for the Business magazine, newest issue first, for the people
 * who look after the magazine page (the owner, and team members given it). Pages never sent aren't listed.
 */
export async function listSentMagazinePages(userId: string): Promise<SentMagazinePage[]> {
  const access = await studioAccess(userId);
  if (!access?.allowed) return [];
  const rows = await prisma.businessMagazinePage.findMany({
    where: { orgId: access.orgId, OR: [{ status: { not: "draft" } }, { submittedAt: { not: null } }] },
    orderBy: { issue: { month: "desc" } },
    take: 24,
    select: { id: true, status: true, design: true, submittedAt: true, reviewNote: true, issue: { select: { month: true, releasedAt: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    month: r.issue.month,
    label: monthLabel(r.issue.month),
    orgName: access.orgName,
    pageCount: readPages(r.design).length,
    status: r.status,
    released: !!r.issue.releasedAt,
    sentAt: r.submittedAt?.toISOString() ?? null,
    reviewNote: r.reviewNote,
    editable: access.canEdit && !r.issue.releasedAt,
  }));
}

/** What the company dashboard shows about the magazine page: the open issue and where the page is. */
export async function studioSummary(userId: string): Promise<{ label: string; status: BusinessPageStatus | "new"; onBusiness: boolean; canEdit: boolean } | null> {
  const access = await studioAccess(userId);
  if (!access?.allowed) return null;
  const month = await openIssueMonth();
  const page = await prisma.businessMagazinePage.findFirst({ where: { orgId: access.orgId, issue: { month } }, select: { status: true } });
  return { label: monthLabel(month), status: page?.status ?? "new", onBusiness: access.onBusiness, canEdit: access.canEdit };
}

/**
 * An author (or reader) who bought Lens Business themselves, from their own dashboard, has the plan but no company
 * yet: companies are otherwise made when a business comes in through the MYHitch hub (lib/hubCompany.ts). Their
 * magazine page belongs to a company, so they set one up first. Returns the name to suggest, or null when this
 * doesn't apply (already in a company, not on Business, Lens staff, suspended).
 */
export async function businessSetupFor(userId: string): Promise<{ suggestedName: string } | null> {
  const [user, membership, plan] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true, suspended: true, displayName: true } }),
    prisma.orgMembership.findFirst({ where: { userId }, select: { id: true } }),
    getPlanCode(userId),
  ]);
  if (!user || user.suspended || membership || plan !== "business") return null;
  if (user.role === "editor" || user.role === "admin") return null;
  return { suggestedName: user.displayName ?? "" };
}

/**
 * Sets up the company of a Lens Business subscriber who has none, with them as its owner. As with the MYHitch hub,
 * an author keeps their author account exactly as it is (role, articles, payouts): they also own the company, and
 * only the company's pages and team use it.
 */
export async function setUpBusiness(userId: string, rawName: string): Promise<Result> {
  const name = rawName.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { error: "Enter your business's name." };
  if (name.length > 120) return { error: "Keep the name under 120 characters." };
  if (!(await businessSetupFor(userId))) return { error: "Your business is already set up, or your account isn't on Lens Business." };
  await prisma.organization.create({ data: { name, members: { create: { userId, orgRole: "owner", isAdmin: true } } } });
  return { ok: true };
}

/** The magazine card on the author dashboard: the company page's state, the one-step setup, or nothing. */
export type AuthorMagazineCard =
  | { kind: "page"; label: string; status: BusinessPageStatus | "new"; canEdit: boolean }
  | { kind: "setup"; suggestedName: string }
  | null;

export async function authorMagazineCard(userId: string): Promise<AuthorMagazineCard> {
  const access = await studioAccess(userId);
  if (access && !access.allowed) return null;
  const summary = await studioSummary(userId);
  if (summary) return summary.onBusiness ? { kind: "page", label: summary.label, status: summary.status, canEdit: summary.canEdit } : null;
  const setup = await businessSetupFor(userId);
  return setup ? { kind: "setup", suggestedName: setup.suggestedName } : null;
}

/**
 * The Business links in the sidebar: the Company Dashboard for anyone in a company; the Magazine Page Studio for the
 * owner and team members given it (or anyone on Lens Business with no company yet, to set one up); team analytics for
 * the owner and team members given it.
 */
export async function businessNavFor(userId: string): Promise<{ studio: boolean; company: boolean; analytics: boolean }> {
  const [membership, plan] = await Promise.all([
    prisma.orgMembership.findFirst({ where: { userId }, select: { isAdmin: true, canMagazine: true, canAnalytics: true } }),
    getPlanCode(userId),
  ]);
  if (!membership) return { studio: plan === "business", company: false, analytics: false };
  return { studio: membership.isAdmin || membership.canMagazine, company: true, analytics: membership.isAdmin || membership.canAnalytics };
}

async function editableIssue(userId: string): Promise<Result<{ access: StudioAccess; issueId: string; month: string }>> {
  const access = await studioAccess(userId);
  if (!access) return { error: "You're not part of a company." };
  if (!access.onBusiness) return { error: "Your own magazine page is part of Lens Business." };
  if (!access.canEdit) return { error: "Your company's owner hasn't given you the magazine page." };
  const issue = await ensureIssue(await openIssueMonth());
  if (issue.releasedAt) return { error: "This issue has just been released. Reload the page to design the next one." };
  return { ok: true, access, issueId: issue.id, month: issue.month };
}

/**
 * Save the company's pages for the open issue ([raw] is { pages: [...] }, or one page). Pages MYHitch is reviewing
 * or has approved go back to draft when they change, so nothing reaches the magazine that MYHitch hasn't seen.
 */
export async function savePageDesign(userId: string, raw: unknown): Promise<Result<{ pages: PageDesign[]; status: BusinessPageStatus }>> {
  const target = await editableIssue(userId);
  if ("error" in target) return target;
  const pages = readPages(raw);
  const stored = storedPages(pages) as object;
  const existing = await prisma.businessMagazinePage.findUnique({
    where: { orgId_issueId: { orgId: target.access.orgId, issueId: target.issueId } },
    select: { design: true, status: true },
  });
  const changed = !existing || JSON.stringify(readPages(existing.design)) !== JSON.stringify(pages);
  const status: BusinessPageStatus = !existing ? "draft" : changed && existing.status !== "changes_requested" ? "draft" : existing.status;
  await prisma.businessMagazinePage.upsert({
    where: { orgId_issueId: { orgId: target.access.orgId, issueId: target.issueId } },
    create: { orgId: target.access.orgId, issueId: target.issueId, design: stored, status: "draft", updatedById: userId },
    update: changed ? { design: stored, status, updatedById: userId, ...(status === "draft" ? { submittedAt: null } : {}) } : {},
  });
  return { ok: true, pages, status };
}

/** Send the open issue's pages to MYHitch for review (saving [raw] first). */
export async function submitPage(userId: string, raw: unknown): Promise<Result<{ pages: PageDesign[] }>> {
  const saved = await savePageDesign(userId, raw);
  if ("error" in saved) return saved;
  const problems = pagesProblems(saved.pages);
  if (problems.length) return { error: problems.join(" ") };
  const target = await editableIssue(userId);
  if ("error" in target) return target;
  await prisma.businessMagazinePage.update({
    where: { orgId_issueId: { orgId: target.access.orgId, issueId: target.issueId } },
    data: { status: "submitted", submittedAt: new Date(), reviewNote: null },
  });
  return { ok: true, pages: saved.pages };
}

/** Take a page MYHitch hasn't reviewed yet back to draft, to keep working on it. */
export async function withdrawPage(userId: string): Promise<Result> {
  const target = await editableIssue(userId);
  if ("error" in target) return target;
  const { count } = await prisma.businessMagazinePage.updateMany({
    where: { orgId: target.access.orgId, issueId: target.issueId, status: "submitted" },
    data: { status: "draft", submittedAt: null },
  });
  return count ? { ok: true } : { error: "There's no page waiting for review." };
}

/** A company's pages for one issue, for its own members to look back at. */
export async function getOwnPage(userId: string, month: string): Promise<{ pages: PageDesign[]; orgName: string } | null> {
  if (!isMonth(month)) return null;
  const access = await studioAccess(userId);
  if (!access) return null;
  const page = await prisma.businessMagazinePage.findFirst({ where: { orgId: access.orgId, issue: { month } }, select: { design: true } });
  return page ? { pages: readPages(page.design), orgName: access.orgName } : null;
}

// ---------------------------------------------------------------------------
// MYHitch's side (review and release)
// ---------------------------------------------------------------------------

export interface ReviewPage {
  id: string;
  orgName: string;
  status: BusinessPageStatus;
  /** The company's pages in this issue, in order. */
  pages: PageDesign[];
  reviewNote: string | null;
  submittedAt: string | null;
  updatedAt: string;
  /** The company's owner still holds Lens Business; a page whose plan ended can't be approved or released. */
  onBusiness: boolean;
}

export interface ReviewIssue {
  month: string;
  label: string;
  title: string | null;
  releasedAt: string | null;
  pages: ReviewPage[];
}

export async function getReviewIssue(month: string): Promise<ReviewIssue> {
  const issue = await prisma.businessIssue.findUnique({ where: { month }, select: { title: true, releasedAt: true } });
  const pages = await prisma.businessMagazinePage.findMany({
    where: { issue: { month } },
    orderBy: [{ submittedAt: "asc" }, { updatedAt: "asc" }],
    select: { id: true, orgId: true, status: true, design: true, reviewNote: true, submittedAt: true, updatedAt: true, org: { select: { name: true } } },
  });
  const plans = await businessByOrg(pages.map((p) => p.orgId));
  return {
    month,
    label: monthLabel(month),
    title: issue?.title ?? null,
    releasedAt: issue?.releasedAt?.toISOString() ?? null,
    pages: pages.map((p) => ({
      id: p.id,
      orgName: p.org.name,
      status: p.status,
      pages: readPages(p.design),
      reviewNote: p.reviewNote,
      submittedAt: p.submittedAt?.toISOString() ?? null,
      updatedAt: p.updatedAt.toISOString(),
      onBusiness: plans.get(p.orgId) ?? false,
    })),
  };
}

/** Whether each company's owner still holds Lens Business. */
async function businessByOrg(orgIds: string[]): Promise<Map<string, boolean>> {
  const ids = [...new Set(orgIds)];
  const rows = await Promise.all(ids.map(async (id) => [id, (await getOrgSeatCapacity(id)).onBusiness] as const));
  return new Map(rows);
}

const PLAN_ENDED_NOTE = "Left out of this issue: the company's Lens Business plan had ended.";

/** The company's owner and editors, who hear about MYHitch's decisions. */
export async function pageManagers(orgId: string): Promise<string[]> {
  const rows = await prisma.orgMembership.findMany({ where: { orgId, OR: [{ isAdmin: true }, { orgRole: { in: ["owner", "editor"] } }] }, select: { userId: true } });
  return [...new Set(rows.map((r) => r.userId))];
}

/** Staff: approve a page for its issue, or send it back with a note. Only pages of unreleased issues. */
export async function reviewPage(staffId: string, pageId: string, decision: "approve" | "changes", note: string): Promise<Result> {
  const page = await prisma.businessMagazinePage.findUnique({
    where: { id: pageId },
    select: { orgId: true, status: true, issue: { select: { month: true, releasedAt: true } } },
  });
  if (!page) return { error: "Page not found." };
  if (page.issue.releasedAt) return { error: "This issue has been released; its pages can't change." };
  if (page.status === "draft") return { error: "The company hasn't sent this page yet." };
  const text = note.trim().slice(0, 1000);
  if (decision === "changes" && !text) return { error: "Say what the company should change." };
  if (decision === "approve" && !(await getOrgSeatCapacity(page.orgId)).onBusiness) {
    return { error: "This company's Lens Business plan has ended, so its page can't go in the magazine." };
  }

  await prisma.businessMagazinePage.update({
    where: { id: pageId },
    data: { status: decision === "approve" ? "approved" : "changes_requested", reviewNote: decision === "approve" ? null : text, reviewedAt: new Date(), reviewedById: staffId },
  });
  const label = monthLabel(page.issue.month);
  const message =
    decision === "approve"
      ? `Your page for the ${label} MYHitch Lens Business magazine was approved. It goes out when the issue is released.`
      : `MYHitch asked for changes to your ${label} Business magazine page: ${text}`;
  const managers = await pageManagers(page.orgId);
  if (managers.length) await prisma.notification.createMany({ data: managers.map((userId) => ({ userId, type: "moderation", text: message })) });
  return { ok: true };
}

/** Staff: release an issue with its approved pages. Pages that weren't approved stay out of it. */
export async function releaseIssue(staffId: string, month: string, title: string): Promise<Result> {
  if (!isMonth(month)) return { error: "Unknown issue." };
  const issue = await prisma.businessIssue.findUnique({ where: { month }, select: { id: true, releasedAt: true } });
  if (!issue) return { error: "No company has designed a page for this issue yet." };
  if (issue.releasedAt) return { error: "This issue is already released." };
  const candidates = await prisma.businessMagazinePage.findMany({ where: { issueId: issue.id, status: "approved" }, select: { id: true, orgId: true } });
  // A company whose plan ended after its page was approved doesn't go in: Business is what pays for the page.
  const plans = await businessByOrg(candidates.map((p) => p.orgId));
  const approved = candidates.filter((p) => plans.get(p.orgId));
  const lapsed = candidates.filter((p) => !plans.get(p.orgId));
  if (!approved.length) {
    return { error: lapsed.length ? "None of the approved companies is still on Lens Business." : "Approve at least one page before releasing the issue." };
  }

  const { count } = await prisma.businessIssue.updateMany({
    where: { id: issue.id, releasedAt: null },
    data: { releasedAt: new Date(), releasedById: staffId, title: title.trim().slice(0, 120) || `MYHitch Lens Business · ${monthLabel(month)}` },
  });
  if (!count) return { error: "This issue is already released." };
  if (lapsed.length) {
    await prisma.businessMagazinePage.updateMany({ where: { id: { in: lapsed.map((p) => p.id) } }, data: { status: "changes_requested", reviewNote: PLAN_ENDED_NOTE } });
  }

  const managers = (await Promise.all(approved.map((p) => pageManagers(p.orgId)))).flat();
  const text = `The ${monthLabel(month)} MYHitch Lens Business magazine is out, with your page in it.`;
  if (managers.length) await prisma.notification.createMany({ data: [...new Set(managers)].map((userId) => ({ userId, type: "publish", text })) });
  return { ok: true };
}

/** Months staff can look at: the open issue, any issue with pages, newest first. */
export async function reviewMonths(): Promise<{ month: string; label: string; released: boolean; waiting: number }[]> {
  const open = await openIssueMonth();
  const issues = await prisma.businessIssue.findMany({
    orderBy: { month: "desc" },
    take: 36,
    select: { month: true, releasedAt: true, _count: { select: { pages: { where: { status: "submitted" } } } } },
  });
  const rows = issues.map((i) => ({ month: i.month, label: monthLabel(i.month), released: !!i.releasedAt, waiting: i._count.pages }));
  if (!rows.some((r) => r.month === open)) rows.unshift({ month: open, label: monthLabel(open), released: false, waiting: 0 });
  return rows.sort((a, b) => b.month.localeCompare(a.month));
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

export interface ReleasedIssueSummary {
  month: string;
  label: string;
  title: string;
  pages: number;
}

export interface ReleasedIssue {
  month: string;
  label: string;
  title: string;
  /** Every company's pages in order (a company's pages stay together). */
  pages: { orgName: string; design: PageDesign }[];
}

const approvedOrder = [{ reviewedAt: "asc" as const }, { id: "asc" as const }];

export async function listReleasedIssues(): Promise<ReleasedIssueSummary[]> {
  const issues = await prisma.businessIssue.findMany({
    where: { releasedAt: { not: null } },
    orderBy: { month: "desc" },
    take: 60,
    select: {
      month: true,
      title: true,
      pages: { where: { status: "approved" }, select: { design: true } },
    },
  });
  return issues
    .map((i) => ({
      month: i.month,
      label: monthLabel(i.month),
      title: i.title ?? `MYHitch Lens Business · ${monthLabel(i.month)}`,
      // A company can have several pages in an issue.
      pages: i.pages.reduce((n, p) => n + readPages(p.design).length, 0),
    }))
    .filter((i) => i.pages > 0);
}

export async function getReleasedIssue(month: string): Promise<ReleasedIssue | null> {
  if (!isMonth(month)) return null;
  const issue = await prisma.businessIssue.findUnique({
    where: { month },
    select: {
      title: true,
      releasedAt: true,
      pages: { where: { status: "approved" }, orderBy: approvedOrder, select: { design: true, org: { select: { name: true } } } },
    },
  });
  if (!issue?.releasedAt || !issue.pages.length) return null;
  return {
    month,
    label: monthLabel(month),
    title: issue.title ?? `MYHitch Lens Business · ${monthLabel(month)}`,
    pages: issue.pages.flatMap((p) => readPages(p.design).map((design) => ({ orgName: p.org.name, design }))),
  };
}
