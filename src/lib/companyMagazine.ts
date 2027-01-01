import "server-only";

import { createHash } from "node:crypto";

import { Prisma, type BusinessPageStatus } from "@/generated/prisma/client";

import { businessSetupFor, isMonth, isOwnImage, monthLabel, pageManagers, studioAccess, type Result, type StudioAccess } from "@/lib/businessMagazine";
import { parsePages, type PageDesign } from "@/lib/businessPageDesign";
import { pagePlainText } from "@/lib/businessPageText";
import {
  cleanLine,
  copyIssue,
  issueProblems,
  issueState,
  MAX_DESIGN_BYTES,
  MAX_OWN_PAGES,
  MAX_TITLE,
  monthHasCome,
  monthsToStart,
  pageName,
  pageSizedImages,
  REVIEW_MIN_WORDS,
  slugOf,
  starterIssue,
  wordCount,
  type IssueDesign,
} from "@/lib/companyMagazineRules";
import { getOrgSeatCapacity } from "@/lib/entitlements";
import { issueOf } from "@/lib/magazine";
import { scanImages, storedReadings } from "@/lib/magazineImageScan";
import { prisma } from "@/lib/prisma";

/**
 * A Lens Business company's own magazine. One issue a month, as many pages as the company wants:
 *  - the people who look after the magazine design the cover and the pages, or upload a design made elsewhere, and
 *    save as they go (/company/magazine);
 *  - they send the issue to MYHitch, which approves it or sends it back with a note (NexBoard,
 *    lib/nexboardBusiness.ts, or Lens's editors when its switch is off);
 *  - once it is approved they publish it, and readers find it at /issues/companies.
 * A published issue can be edited again: readers keep the approved version until the new one is approved and published.
 */

export const readIssue = (raw: unknown): IssueDesign => {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const name = cleanLine(o.name, MAX_TITLE);
  return { title: cleanLine(o.title, MAX_TITLE), ...(name ? { name } : {}), pages: parsePages(o.pages ?? [], isOwnImage, MAX_OWN_PAGES) };
};

const sameContent = (a: IssueDesign, b: IssueDesign) => a.title === b.title && JSON.stringify(a.pages) === JSON.stringify(b.pages);
/** Names the words and layout of a version, so a browser can say which one it was working from. */
const versionOf = (d: IssueDesign) => createHash("sha256").update(JSON.stringify([d.title, d.pages])).digest("hex").slice(0, 20);
const thisMonth = () => issueOf(new Date()).issueId;

/** The readers' address of one issue. */
export const issueHref = (slug: string, month: string) => `/issues/companies/${slug}/${month}`;

async function editor(userId: string): Promise<Result<{ access: StudioAccess }>> {
  const access = await studioAccess(userId);
  if (!access) return { error: "You're not part of a company." };
  if (!access.onBusiness) return { error: "Your own magazine is part of Lens Business." };
  if (!access.canEdit) return { error: "Your company's owner hasn't given you the magazine." };
  return { ok: true, access };
}

// ---------------------------------------------------------------------------
// The company's magazine and its issues
// ---------------------------------------------------------------------------

export interface OwnIssueRow {
  id: string;
  month: string;
  label: string;
  title: string;
  pageCount: number;
  cover: PageDesign;
  state: BusinessPageStatus | "live";
  online: boolean;
  takenDown: boolean;
  reviewNote: string | null;
  publishedAt: string | null;
  submittedAt: string | null;
  updatedAt: string;
  /** Its month has come, so it can be published once approved. */
  canPublishNow: boolean;
  href: string;
}

export interface OwnMagazineState {
  access: StudioAccess;
  magazine: { id: string; name: string; slug: string } | null;
  issues: OwnIssueRow[];
  /** Months a new issue can be started for. */
  startable: { month: string; label: string }[];
}

type IssueRecord = Prisma.CompanyMagazineIssueGetPayload<object>;

function rowOf(i: IssueRecord, slug: string): OwnIssueRow {
  const design = readIssue(i.design);
  const { state, online } = issueState(i);
  return {
    id: i.id,
    month: i.month,
    label: monthLabel(i.month),
    title: design.title,
    pageCount: design.pages.length,
    cover: design.pages[0],
    state,
    online,
    takenDown: !!i.takenDownAt,
    reviewNote: i.reviewNote,
    publishedAt: i.publishedAt?.toISOString() ?? null,
    submittedAt: i.submittedAt?.toISOString() ?? null,
    updatedAt: i.updatedAt.toISOString(),
    canPublishNow: monthHasCome(i.month, thisMonth()),
    href: issueHref(slug, i.month),
  };
}

export async function getOwnMagazine(userId: string): Promise<OwnMagazineState | null> {
  const access = await studioAccess(userId);
  if (!access) return null;
  const magazine = await prisma.companyMagazine.findUnique({ where: { orgId: access.orgId }, include: { issues: { orderBy: { month: "desc" } } } });
  const issues = magazine?.issues.map((i) => rowOf(i, magazine.slug)) ?? [];
  return {
    access,
    magazine: magazine ? { id: magazine.id, name: magazine.name, slug: magazine.slug } : null,
    issues,
    startable: monthsToStart(thisMonth(), issues.map((i) => i.month)).map((month) => ({ month, label: monthLabel(month) })),
  };
}

export interface MagazineSummary {
  onBusiness: boolean;
  canEdit: boolean;
  /** The magazine's name, once the company has started it. */
  name: string | null;
  /** Its newest issue and where that is. */
  latest: { label: string; state: OwnIssueRow["state"] } | null;
}

/** What the dashboards show about the company's magazine; null for someone who doesn't look after it. */
export async function magazineSummary(userId: string): Promise<MagazineSummary | null> {
  const access = await studioAccess(userId);
  if (!access?.allowed) return null;
  const magazine = await prisma.companyMagazine.findUnique({
    where: { orgId: access.orgId },
    select: { name: true, issues: { orderBy: { month: "desc" }, take: 1, select: { month: true, status: true, reviewedAt: true, liveAt: true, takenDownAt: true } } },
  });
  const last = magazine?.issues[0];
  return {
    onBusiness: access.onBusiness,
    canEdit: access.canEdit,
    name: magazine?.name ?? null,
    latest: last ? { label: monthLabel(last.month), state: issueState(last).state } : null,
  };
}

/** The magazine card on the author dashboard and billing page: the magazine, the one-step company setup, or nothing. */
export type MagazineCard = ({ kind: "magazine" } & MagazineSummary) | { kind: "setup"; suggestedName: string } | null;

export async function magazineCard(userId: string): Promise<MagazineCard> {
  const summary = await magazineSummary(userId);
  if (summary) return summary.onBusiness ? { kind: "magazine", ...summary } : null;
  // Null for someone already in a company.
  const setup = await businessSetupFor(userId);
  return setup ? { kind: "setup", suggestedName: setup.suggestedName } : null;
}

/** Starts the company's magazine, or renames it. Readers see a new name from the next issue MYHitch approves. */
export async function saveMagazineName(userId: string, rawName: unknown): Promise<Result> {
  const who = await editor(userId);
  if ("error" in who) return who;
  const name = cleanLine(rawName, MAX_TITLE);
  if (name.length < 2) return { error: "Enter your magazine's name." };
  const { orgId } = who.access;
  const { count } = await prisma.companyMagazine.updateMany({ where: { orgId }, data: { name } });
  if (count) return { ok: true };
  const base = slugOf(name);
  for (let n = 1; n <= 50; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    try {
      await prisma.companyMagazine.create({ data: { orgId, name, slug } });
      return { ok: true };
    } catch (err) {
      // Taken address: try the next one. Or a colleague set the magazine up a moment ago.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
      if (await prisma.companyMagazine.findUnique({ where: { orgId }, select: { id: true } })) return { ok: true };
    }
  }
  return { error: "That name is taken. Try another one." };
}

/** Starts the issue of [month], new or as a copy of the company's latest one. */
export async function startIssue(userId: string, month: unknown, copyLast: boolean): Promise<Result<{ month: string }>> {
  const who = await editor(userId);
  if ("error" in who) return who;
  const magazine = await prisma.companyMagazine.findUnique({
    where: { orgId: who.access.orgId },
    select: { id: true, name: true, issues: { orderBy: { month: "desc" }, select: { month: true } } },
  });
  if (!magazine) return { error: "Name your magazine first." };
  if (!isMonth(month) || !monthsToStart(thisMonth(), magazine.issues.map((i) => i.month)).includes(month)) return { error: "You already have an issue for that month, or it's too far ahead." };
  const last = copyLast ? await prisma.companyMagazineIssue.findFirst({ where: { magazineId: magazine.id }, orderBy: { month: "desc" }, select: { design: true } }) : null;
  const design: IssueDesign = { title: `${magazine.name} · ${monthLabel(month)}`.slice(0, MAX_TITLE), pages: last ? copyIssue(readIssue(last.design).pages) : starterIssue(magazine.name) };
  await prisma.companyMagazineIssue.upsert({
    where: { magazineId_month: { magazineId: magazine.id, month } },
    create: { magazineId: magazine.id, month, design: design as object, updatedById: userId },
    update: {},
  });
  return { ok: true, month };
}

/** Deletes an issue readers have never seen. */
export async function deleteDraftIssue(userId: string, issueId: string): Promise<Result> {
  const who = await editor(userId);
  if ("error" in who) return who;
  const { count } = await prisma.companyMagazineIssue.deleteMany({
    where: { id: issueId, magazine: { orgId: who.access.orgId }, publishedAt: null, status: { not: "submitted" } },
  });
  return count ? { ok: true } : { error: "Only an issue that was never published, and isn't with MYHitch, can be deleted." };
}

// ---------------------------------------------------------------------------
// The studio
// ---------------------------------------------------------------------------

export interface OwnStudioState {
  access: StudioAccess;
  magazine: { name: string; slug: string };
  issue: OwnIssueRow & { pages: PageDesign[]; status: BusinessPageStatus; version: string };
  /** The company's most recent other issue, to copy pages from. */
  last: { label: string; pages: PageDesign[] } | null;
}

export async function getOwnStudio(userId: string, month: string): Promise<OwnStudioState | null> {
  if (!isMonth(month)) return null;
  const access = await studioAccess(userId);
  if (!access?.allowed) return null;
  const magazine = await prisma.companyMagazine.findUnique({ where: { orgId: access.orgId }, select: { id: true, name: true, slug: true } });
  if (!magazine) return null;
  const [issue, last] = await Promise.all([
    prisma.companyMagazineIssue.findUnique({ where: { magazineId_month: { magazineId: magazine.id, month } } }),
    prisma.companyMagazineIssue.findFirst({ where: { magazineId: magazine.id, month: { not: month } }, orderBy: { month: "desc" }, select: { month: true, design: true } }),
  ]);
  if (!issue) return null;
  const design = readIssue(issue.design);
  return {
    access,
    magazine: { name: magazine.name, slug: magazine.slug },
    issue: { ...rowOf(issue, magazine.slug), pages: design.pages, status: issue.status, version: versionOf(design) },
    last: last ? { label: monthLabel(last.month), pages: readIssue(last.design).pages } : null,
  };
}

const STALE = "Someone else in your company changed this issue after you opened it. Copy anything you need, then reload the page to see their version.";

async function ownIssue(userId: string, issueId: string): Promise<Result<{ access: StudioAccess; name: string; issue: IssueRecord }>> {
  const who = await editor(userId);
  if ("error" in who) return who;
  const row = await prisma.companyMagazineIssue.findFirst({ where: { id: issueId, magazine: { orgId: who.access.orgId } }, include: { magazine: { select: { name: true } } } });
  if (!row) return { error: "Issue not found." };
  const { magazine, ...issue } = row;
  return { ok: true, access: who.access, name: magazine.name, issue };
}

export type SavedIssue = { title: string; pages: PageDesign[]; status: BusinessPageStatus; version: string };

/**
 * Save the version being worked on. [base] is the version the browser started from, so two people can't silently undo
 * each other's work. An issue MYHitch has or has approved goes back to draft when it changes; what readers see stays.
 */
export async function saveIssue(userId: string, issueId: string, raw: { title?: unknown; pages?: unknown }, base: unknown): Promise<Result<SavedIssue>> {
  const target = await ownIssue(userId, issueId);
  if ("error" in target) return target;
  const { issue } = target;
  const current = readIssue(issue.design);
  if (base !== versionOf(current)) return { error: STALE };
  if (Array.isArray(raw.pages) && raw.pages.length > MAX_OWN_PAGES) return { error: `An issue can have up to ${MAX_OWN_PAGES} pages.` };
  const next = readIssue({ title: raw.title, pages: raw.pages });
  if (Buffer.byteLength(JSON.stringify(next)) > MAX_DESIGN_BYTES) return { error: "This issue holds too much text to save. Shorten some pages." };
  const saved = { ok: true as const, title: next.title, pages: next.pages, version: versionOf(next) };
  if (sameContent(current, next)) return { ...saved, status: issue.status };

  const status: BusinessPageStatus = issue.status === "changes_requested" ? "changes_requested" : "draft";
  const now = new Date(Math.max(Date.now(), issue.updatedAt.getTime() + 1));
  const { count } = await prisma.companyMagazineIssue.updateMany({
    where: { id: issue.id, updatedAt: issue.updatedAt },
    data: { design: next as object, status, updatedById: userId, updatedAt: now, ...(status === "draft" ? { submittedAt: null } : {}) },
  });
  if (!count) return { error: STALE };
  return { ...saved, status };
}

/** Save, then send the issue to MYHitch. The pictures that hold whole pages are read first, so the checks see their words. */
export async function submitIssue(userId: string, issueId: string, raw: { title?: unknown; pages?: unknown }, base: unknown): Promise<Result<SavedIssue & { notice: string | null }>> {
  const saved = await saveIssue(userId, issueId, raw, base);
  if ("error" in saved) return saved;
  const problems = issueProblems(saved.title, saved.pages);
  if (problems.length) return { error: problems.slice(0, 8).join(" ") };
  const target = await ownIssue(userId, issueId);
  if ("error" in target) return target;

  if (versionOf(readIssue(target.issue.design)) !== saved.version) return { error: STALE };
  if (target.issue.takenDownAt && target.issue.published && sameContent(readIssue(target.issue.published), readIssue(target.issue.design))) {
    return { error: "MYHitch took this version off the site. Change what it asked for, then send the issue again." };
  }

  const images = saved.pages.map(pageSizedImages);
  const readings = process.env.ANTHROPIC_API_KEY ? await scanImages(target.access.orgId, images.flat()) : new Map<string, { text: string; problem: string | null }>();
  const blocked = images.flatMap((urls, i) => urls.flatMap((u) => (readings.get(u)?.problem ? [`${pageName(i)}: ${readings.get(u)!.problem}`] : [])));
  if (blocked.length) return { error: blocked.slice(0, 5).join(" ") };
  const unread = process.env.ANTHROPIC_API_KEY ? images.flatMap((urls, i) => (urls.some((u) => !readings.has(u)) ? [pageName(i)] : [])) : [];
  if (unread.length) return { error: `Your work is saved, but these pages couldn't be read for the check: ${unread.slice(0, 8).join(", ")}. Please send it again in a minute.` };

  const design: IssueDesign = { title: saved.title, name: target.name, pages: saved.pages };
  const now = new Date(Math.max(Date.now(), target.issue.updatedAt.getTime() + 1));
  const { count } = await prisma.companyMagazineIssue.updateMany({
    where: { id: issueId, updatedAt: target.issue.updatedAt },
    data: { design: design as object, status: "submitted", submittedAt: now, reviewNote: null, updatedAt: now },
  });
  if (!count) return { error: STALE };
  const thin = (await reviewUnits(design)).filter((u) => wordCount(u.text) < REVIEW_MIN_WORDS).map((u) => pageName(u.number - 1));
  return {
    ...saved,
    status: "submitted",
    notice: thin.length ? `MYHitch's check usually sends back pages with fewer than ${REVIEW_MIN_WORDS} words: ${thin.slice(0, 10).join(", ")}${thin.length > 10 ? " and more" : ""}.` : null,
  };
}

export async function withdrawIssue(userId: string, issueId: string): Promise<Result> {
  const target = await ownIssue(userId, issueId);
  if ("error" in target) return target;
  const now = new Date(Math.max(Date.now(), target.issue.updatedAt.getTime() + 1));
  const { count } = await prisma.companyMagazineIssue.updateMany({ where: { id: issueId, status: "submitted" }, data: { status: "draft", submittedAt: null, updatedAt: now } });
  return count ? { ok: true } : { error: "This issue isn't waiting for review any more. Reload the page." };
}

/** Publish the approved version: readers see exactly what MYHitch approved. Also puts out an approved new version. */
export async function publishIssue(userId: string, issueId: string): Promise<Result> {
  const target = await ownIssue(userId, issueId);
  if ("error" in target) return target;
  const { issue } = target;
  if (issue.status !== "approved") return { error: "MYHitch has to approve this version before it can be published." };
  if (!monthHasCome(issue.month, thisMonth())) return { error: `This is your ${monthLabel(issue.month)} issue. You can publish it from the first day of ${monthLabel(issue.month)}.` };
  const now = new Date(Math.max(Date.now(), issue.updatedAt.getTime() + 1));
  const { count } = await prisma.companyMagazineIssue.updateMany({
    where: { id: issueId, status: "approved", updatedAt: issue.updatedAt },
    data: { published: issue.design as object, publishedAt: issue.publishedAt ?? now, liveAt: now, takenDownAt: null, updatedAt: now },
  });
  return count ? { ok: true } : { error: STALE };
}

// ---------------------------------------------------------------------------
// MYHitch's side
// ---------------------------------------------------------------------------

/**
 * The issue as MYHitch's checks read it: one entry a page, with the words inside uploaded pictures. The cover is read
 * together with the first page after it, since a cover is meant to have few words; nothing on it is left out.
 */
export async function reviewUnits(d: IssueDesign): Promise<{ number: number; pages: PageDesign[]; text: string }[]> {
  const readings = await storedReadings(d.pages.flatMap(pageSizedImages));
  const words = (p: PageDesign) => [pagePlainText([p]), ...pageSizedImages(p).map((u) => readings.get(u) ?? "")].filter(Boolean).join("\n\n");
  const [cover, first, ...rest] = d.pages;
  const opening = first ? [cover, first] : [cover];
  return [
    { number: opening.length, pages: opening, text: [d.name ?? "", d.title, ...opening.map(words)].filter(Boolean).join("\n\n") },
    ...rest.map((p, i) => ({ number: i + 3, pages: [p], text: words(p) })),
  ];
}

const sentIssue = { magazine: { select: { orgId: true, name: true, slug: true, org: { select: { name: true } } } } } as const;

/** Issues that were sent to MYHitch, newest first. */
export async function listSentIssues(status: BusinessPageStatus | null, take = 200) {
  return prisma.companyMagazineIssue.findMany({
    where: status ? { status } : { status: { not: "draft" } },
    orderBy: [{ submittedAt: "desc" }, { updatedAt: "desc" }],
    take,
    include: sentIssue,
  });
}

export const findIssue = (id: string) => prisma.companyMagazineIssue.findUnique({ where: { id }, include: sentIssue });

/**
 * Approve an issue, or send it back with a note. Sending back the very version readers can see also takes it off the
 * site. Applies only to the version that was read ([seen], its updatedAt).
 */
export async function reviewIssue(staffId: string, id: string, decision: "approve" | "changes", note: string, seen?: Date): Promise<Result> {
  const issue = await findIssue(id);
  if (!issue || (seen && seen.getTime() !== issue.updatedAt.getTime())) return { error: issue ? "The issue changed in the meantime." : "Issue not found." };
  if (issue.status === "draft") return { error: "The company hasn't sent this issue, or took it back to edit it." };
  const text = note.trim().slice(0, 1000);
  if (decision === "changes" && !text) return { error: "Say what the company should change." };
  if (decision === "approve" && issue.status === "approved") return { ok: true };
  if (decision === "approve" && !(await getOrgSeatCapacity(issue.magazine.orgId)).onBusiness) return { error: "This company's Lens Business plan has ended, so its magazine can't be approved." };

  const offline = decision === "changes" && issueState(issue).state === "live";
  const now = new Date(Math.max(Date.now(), issue.updatedAt.getTime() + 1));
  const { count } = await prisma.companyMagazineIssue.updateMany({
    where: { id, updatedAt: issue.updatedAt },
    data: {
      status: decision === "approve" ? "approved" : "changes_requested",
      reviewNote: decision === "approve" ? null : text,
      reviewedAt: now,
      reviewedById: staffId,
      updatedAt: now,
      ...(offline ? { takenDownAt: now } : {}),
    },
  });
  if (!count) return { error: "The issue changed in the meantime." };
  const what = `the ${monthLabel(issue.month)} issue of ${issue.magazine.name}`;
  await tell(
    issue.magazine.orgId,
    decision === "approve" ? `MYHitch approved ${what}. You can publish it now in the Magazine Studio.` : `MYHitch asked for changes to ${what}${offline ? " and took it off the site" : ""}: ${text}`,
  );
  return { ok: true };
}

/** Staff: take a published issue off the site, whatever its company is working on now. */
export async function takeDownIssue(staffId: string, id: string, note: string): Promise<Result> {
  const text = note.trim().slice(0, 1000);
  if (!text) return { error: "Say why the issue is taken down." };
  const issue = await findIssue(id);
  if (!issue || !issueState(issue).online) return { error: "This issue isn't on the site." };
  const now = new Date(Math.max(Date.now(), issue.updatedAt.getTime() + 1));
  await prisma.companyMagazineIssue.update({ where: { id }, data: { takenDownAt: now, status: "changes_requested", reviewNote: text, reviewedAt: now, reviewedById: staffId, submittedAt: null, updatedAt: now } });
  await tell(issue.magazine.orgId, `MYHitch took the ${monthLabel(issue.month)} issue of ${issue.magazine.name} off the site: ${text}`);
  return { ok: true };
}

async function tell(orgId: string, text: string) {
  const managers = await pageManagers(orgId);
  if (managers.length) await prisma.notification.createMany({ data: managers.map((userId) => ({ userId, type: "moderation" as const, text })) });
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

const online = { published: { not: Prisma.DbNull }, liveAt: { not: null }, takenDownAt: null } satisfies Prisma.CompanyMagazineIssueWhereInput;

export interface ShelfIssue {
  slug: string;
  month: string;
  label: string;
  name: string;
  title: string;
  orgName: string;
  cover: PageDesign;
  pageCount: number;
  href: string;
}

/** Published issues, newest first: every company's latest, or all of one magazine's. */
export async function listPublishedIssues(slug?: string): Promise<ShelfIssue[]> {
  const rows = await prisma.companyMagazineIssue.findMany({
    where: { ...online, ...(slug ? { magazine: { slug } } : {}) },
    orderBy: [{ month: "desc" }, { publishedAt: "desc" }],
    ...(slug ? {} : { distinct: ["magazineId" as const] }),
    take: 60,
    select: { month: true, published: true, magazine: { select: { slug: true, name: true, org: { select: { name: true } } } } },
  });
  return rows.map((r) => {
    const d = readIssue(r.published);
    return {
      slug: r.magazine.slug,
      month: r.month,
      label: monthLabel(r.month),
      name: d.name ?? r.magazine.name,
      title: d.title,
      orgName: r.magazine.org.name,
      cover: d.pages[0],
      pageCount: d.pages.length,
      href: issueHref(r.magazine.slug, r.month),
    };
  });
}

export interface PublishedIssue {
  slug: string;
  month: string;
  label: string;
  name: string;
  title: string;
  orgName: string;
  pages: PageDesign[];
}

export async function getPublishedIssue(slug: string, month: string): Promise<PublishedIssue | null> {
  if (!isMonth(month)) return null;
  const r = await prisma.companyMagazineIssue.findFirst({
    where: { ...online, month, magazine: { slug } },
    select: { published: true, magazine: { select: { name: true, org: { select: { name: true } } } } },
  });
  if (!r) return null;
  const d = readIssue(r.published);
  return { slug, month, label: monthLabel(month), name: d.name ?? r.magazine.name, title: d.title, orgName: r.magazine.org.name, pages: d.pages };
}

// ---------------------------------------------------------------------------
// Lists for the staff page and the Submit section
// ---------------------------------------------------------------------------

export interface StaffIssueRow {
  id: string;
  orgName: string;
  magazine: string;
  label: string;
  title: string;
  pageCount: number;
  state: BusinessPageStatus | "live";
  online: boolean;
  submittedAt: string | null;
  href: string;
}

const staffRow = (i: Prisma.CompanyMagazineIssueGetPayload<{ include: typeof sentIssue }>): StaffIssueRow => {
  const row = rowOf(i, i.magazine.slug);
  const { name } = readIssue(i.design);
  return { id: i.id, orgName: i.magazine.org.name, magazine: name ?? i.magazine.name, label: row.label, title: row.title, pageCount: row.pageCount, state: row.state, online: row.online, submittedAt: row.submittedAt, href: row.href };
};

/** Every issue sent to MYHitch or on the site, those waiting first. */
export async function listIssuesForStaff(): Promise<StaffIssueRow[]> {
  const rows = await prisma.companyMagazineIssue.findMany({
    where: { OR: [{ status: { not: "draft" } }, { publishedAt: { not: null } }] },
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
    include: sentIssue,
  });
  return rows.map(staffRow).sort((a, b) => Number(b.state === "submitted") - Number(a.state === "submitted"));
}

/**
 * One issue for staff to look at: the version sent to MYHitch, or, while the company is working on another one (a
 * draft is its own business), the version readers see.
 */
export async function getIssueForStaff(id: string): Promise<{ row: StaffIssueRow; showing: "sent" | "published"; pages: PageDesign[]; title: string; reviewNote: string | null } | null> {
  const issue = await findIssue(id);
  if (!issue) return null;
  const sent = issue.status !== "draft";
  if (!sent && !issue.published) return null;
  const design = readIssue(sent ? issue.design : issue.published);
  return { row: staffRow(issue), showing: sent ? "sent" : "published", pages: design.pages, title: design.title, reviewNote: issue.reviewNote };
}

/** The company's own issues that were sent to MYHitch, for the people who look after the magazine (Submit Article). */
export async function listMySentIssues(userId: string): Promise<OwnIssueRow[]> {
  const access = await studioAccess(userId);
  if (!access?.allowed) return [];
  const rows = await prisma.companyMagazineIssue.findMany({
    where: { magazine: { orgId: access.orgId }, OR: [{ status: { not: "draft" } }, { publishedAt: { not: null } }] },
    orderBy: { month: "desc" },
    take: 24,
    include: { magazine: { select: { slug: true } } },
  });
  return rows.map((r) => rowOf(r, r.magazine.slug));
}
