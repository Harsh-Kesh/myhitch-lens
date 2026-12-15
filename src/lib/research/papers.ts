import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

import { findMembership } from "@/lib/institutions";
import { KeyThrottle } from "@/lib/keyThrottle";
import { isLicenseCode } from "@/lib/licenses";
import { prisma } from "@/lib/prisma";
import { abilitiesOf, featureName, isMemberRole, paperCan, type MemberRole, type PaperAbility, type PaperRole } from "@/lib/research/access";
import { isCitationStyle, isCiteKey, makeCiteKey, parseReferenceFile, sanitizeRef, type CitationStyle, type RefData } from "@/lib/research/citations";
import { sanitizeSectionHtml, sectionWords, type PaperFigure } from "@/lib/research/render";
import { sameJson } from "@/lib/research/publishCheck";
import { removeStoredFile } from "@/lib/storage";
import { isTemplateId, startingSections, templateById, type PaperSection } from "@/lib/research/templates";
import type { HealthCheck } from "@/lib/research/health";

/**
 * Research Studio papers on the server: who may open a paper and what they may do, loading it for the workspace,
 * and every change to it. Each function re-checks the caller's role on the paper.
 */

export type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

const PAPER_ACCESS_SELECT = { id: true, ownerId: true, institutionId: true, circleId: true, status: true, title: true } as const;
type PaperAccessRow = { id: string; ownerId: string; institutionId: string | null; circleId: string | null; status: string; title: string };

/**
 * The caller's role on the paper, or null when they can't open it.
 *
 * On a university paper, the university's roles (supervisor, co-supervisor, the institution's editors, circle peers)
 * last only while the caller is an active member of that university: someone removed (or whose university is
 * revoked) loses the paper at once, without anyone having to clean up its People tab. A co-author can be anyone
 * on Lens, so that role doesn't depend on membership.
 */
export async function roleOn(userId: string, paper: PaperAccessRow): Promise<PaperRole | null> {
  if (paper.ownerId === userId) return "owner";
  const [member, membership] = await Promise.all([
    prisma.paperMember.findUnique({ where: { paperId_userId: { paperId: paper.id, userId } }, select: { role: true } }),
    paper.institutionId ? findMembership(userId) : Promise.resolve(null),
  ]);
  const inInstitution = !paper.institutionId || membership?.institution.id === paper.institutionId;
  if (member && isMemberRole(member.role) && (member.role === "coauthor" || inInstitution)) return member.role;
  if (!inInstitution) return null;
  if (paper.institutionId && paper.status !== "draft") {
    // Institution editors and admins see papers once they're shared with a supervisor (drafts stay private).
    const m = membership;
    if (m && m.institution.id === paper.institutionId && (m.role === "owner" || m.role === "admin" || m.role === "editor")) return "institution";
  }
  if (paper.circleId) {
    const cm = await prisma.reviewCircleMember.findUnique({ where: { circleId_userId: { circleId: paper.circleId, userId } }, select: { id: true } });
    if (cm) return "peer";
  }
  return null;
}

/** The paper and the caller's role, when the role allows `ability`. */
export async function paperFor(userId: string, paperId: string, ability: PaperAbility): Promise<R<{ paper: PaperAccessRow; role: PaperRole }>> {
  if (typeof paperId !== "string" || !paperId) return fail("Paper not found.");
  const paper = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: PAPER_ACCESS_SELECT });
  if (!paper) return fail("Paper not found.");
  const role = await roleOn(userId, paper);
  if (!role) return fail("Paper not found.");
  if (!paperCan(role, ability)) return fail("Your role on this paper can't do that.");
  return { ok: true, paper, role };
}

async function notify(userIds: string[], text: string): Promise<void> {
  const ids = [...new Set(userIds)];
  if (ids.length) await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, type: "system", text: text.slice(0, 500) })) });
}

async function peopleOf(paperId: string, roles: MemberRole[]): Promise<string[]> {
  const rows = await prisma.paperMember.findMany({ where: { paperId, role: { in: roles } }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface ReferenceView {
  id: string;
  key: string;
  data: RefData;
  doiStatus: string | null;
  retracted: boolean;
}

export interface CommentView {
  id: string;
  authorId: string;
  authorName: string;
  sectionId: string | null;
  quote: string | null;
  suggestion: string | null;
  body: string;
  status: string;
  parentId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ReportView {
  id: string;
  score: number;
  checks: HealthCheck[];
  originalityStatus: string;
  originalityScore: number | null;
  aiTextPercent: number | null;
  createdAt: string;
  runByName: string;
}

export interface PeerReviewView {
  id: string;
  reviewerId: string;
  reviewerName: string;
  scores: Record<string, number>;
  strengths: string;
  improvements: string;
  helpful: boolean | null;
  createdAt: string;
}

export interface PaperView {
  id: string;
  title: string;
  paperType: string;
  abstract: string;
  keywords: string[];
  sections: PaperSection[];
  figures: PaperFigure[];
  citationStyle: CitationStyle;
  license: string;
  embargoUntil: string | null;
  status: string;
  aiStatement: string | null;
  aiDeclaredAt: string | null;
  dueAt: string | null;
  award: string | null;
  circleId: string | null;
  article: { id: string; status: string; slug: string; publishedAt: string | null } | null;
  updatedAt: string;
  owner: { id: string; name: string };
  institution: { id: string; name: string } | null;
  references: ReferenceView[];
  members: { userId: string; name: string; role: MemberRole }[];
  files: { id: string; name: string; url: string; mime: string; size: number; createdAt: string }[];
  versions: { id: string; number: number; label: string | null; words: number; createdAt: string }[];
  comments: CommentView[];
  aiUses: { feature: string; name: string; count: number; last: string }[];
  report: ReportView | null;
  peerReviews: PeerReviewView[];
  myRole: PaperRole;
  abilities: PaperAbility[];
  me: string;
}

export function parseSections(raw: Prisma.JsonValue): PaperSection[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => {
      const o = s as Record<string, unknown>;
      return typeof o?.id === "string" && typeof o.heading === "string" ? { id: o.id, heading: o.heading, html: typeof o.html === "string" ? o.html : "" } : null;
    })
    .filter((s): s is PaperSection => s !== null);
}

export function parseFigures(raw: Prisma.JsonValue): PaperFigure[] {
  return sanitizeFigures(raw) ?? [];
}

export function reportViewOf(r: { id: string; score: number; checks: Prisma.JsonValue; originalityStatus: string; originalityScore: number | null; aiTextPercent: number | null; createdAt: Date }, runByName: string): ReportView {
  return {
    id: r.id,
    score: r.score,
    checks: Array.isArray(r.checks) ? (r.checks as unknown as HealthCheck[]) : [],
    originalityStatus: r.originalityStatus,
    originalityScore: r.originalityScore,
    aiTextPercent: r.aiTextPercent,
    createdAt: r.createdAt.toISOString(),
    runByName,
  };
}

export async function loadPaper(userId: string, paperId: string): Promise<PaperView | null> {
  const access = await paperFor(userId, paperId, "view");
  if (!access.ok) return null;
  const p = await prisma.researchPaper.findUnique({
    where: { id: paperId },
    include: {
      owner: { select: { id: true, displayName: true } },
      institution: { select: { id: true, name: true } },
      article: { select: { id: true, status: true, slug: true, publishedAt: true } },
      references: { orderBy: { createdAt: "asc" } },
      members: { include: { user: { select: { displayName: true } } }, orderBy: { createdAt: "asc" } },
      files: { orderBy: { createdAt: "desc" } },
      versions: { orderBy: { number: "desc" }, select: { id: true, number: true, label: true, words: true, createdAt: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { displayName: true } } } },
      healthReports: { orderBy: { createdAt: "desc" }, take: 1 },
      peerReviews: { orderBy: { createdAt: "asc" }, include: { reviewer: { select: { displayName: true } } } },
    },
  });
  if (!p) return null;
  const role = access.role;
  const uses = await prisma.aiUseLog.groupBy({ by: ["feature"], where: { paperId }, _count: { _all: true }, _max: { createdAt: true } });
  const report = p.healthReports[0];
  const runBy = report ? await prisma.user.findUnique({ where: { id: report.runById }, select: { displayName: true } }) : null;
  // Peers see only their own review; the author and supervisors see all of them.
  const reviews = role === "peer" ? p.peerReviews.filter((r) => r.reviewerId === userId) : p.peerReviews;
  return {
    id: p.id,
    title: p.title,
    paperType: p.paperType,
    abstract: p.abstract,
    keywords: p.keywords,
    sections: parseSections(p.sections),
    figures: parseFigures(p.figures),
    citationStyle: isCitationStyle(p.citationStyle) ? p.citationStyle : "apa",
    license: p.license,
    embargoUntil: p.embargoUntil?.toISOString() ?? null,
    status: p.status,
    aiStatement: p.aiStatement,
    aiDeclaredAt: p.aiDeclaredAt?.toISOString() ?? null,
    dueAt: p.dueAt?.toISOString() ?? null,
    award: p.award,
    circleId: p.circleId,
    article: p.article ? { id: p.article.id, status: p.article.status, slug: p.article.slug, publishedAt: p.article.publishedAt?.toISOString() ?? null } : null,
    updatedAt: p.updatedAt.toISOString(),
    owner: { id: p.owner.id, name: p.owner.displayName },
    institution: p.institution,
    references: p.references.map((r) => ({ id: r.id, key: r.key, data: sanitizeRef(r.data) ?? { type: "article", authors: [], title: "(unreadable reference)" }, doiStatus: r.doiStatus, retracted: r.retracted })),
    members: p.members.filter((m) => isMemberRole(m.role)).map((m) => ({ userId: m.userId, name: m.user.displayName, role: m.role as MemberRole })),
    files: role === "peer" ? [] : p.files.map((f) => ({ id: f.id, name: f.name, url: `/api/research/${encodeURIComponent(p.id)}/files?file=${encodeURIComponent(f.id)}`, mime: f.mime, size: f.size, createdAt: f.createdAt.toISOString() })),
    versions: p.versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
    comments: role === "peer" ? [] : p.comments.map((c) => ({ id: c.id, authorId: c.authorId, authorName: c.author.displayName, sectionId: c.sectionId, quote: c.quote, suggestion: c.suggestion, body: c.body, status: c.status, parentId: c.parentId, createdAt: c.createdAt.toISOString(), resolvedAt: c.resolvedAt?.toISOString() ?? null })),
    aiUses: uses.map((u) => ({ feature: u.feature, name: featureName(u.feature), count: u._count._all, last: u._max.createdAt?.toISOString() ?? "" })),
    report: report && role !== "peer" ? reportViewOf(report, runBy?.displayName ?? "") : null,
    peerReviews: reviews.map((r) => ({ id: r.id, reviewerId: r.reviewerId, reviewerName: r.reviewer.displayName, scores: (r.scores ?? {}) as Record<string, number>, strengths: r.strengths, improvements: r.improvements, helpful: r.helpful, createdAt: r.createdAt.toISOString() })),
    myRole: role,
    abilities: abilitiesOf(role),
    me: userId,
  };
}

export interface PaperListItem {
  id: string;
  title: string;
  paperType: string;
  status: string;
  role: PaperRole;
  ownerName: string;
  words: number;
  dueAt: string | null;
  score: number | null;
  openComments: number;
  updatedAt: string;
}

const LIST_INCLUDE = {
  owner: { select: { displayName: true } },
  healthReports: { orderBy: { createdAt: "desc" as const }, take: 1, select: { score: true } },
  _count: { select: { comments: { where: { status: "open" } } } },
} as const;

type ListRow = Prisma.ResearchPaperGetPayload<{ include: typeof LIST_INCLUDE }>;

function listItem(p: ListRow, role: PaperRole): PaperListItem {
  return {
    id: p.id,
    title: p.title || "Untitled paper",
    paperType: p.paperType,
    status: p.status,
    role,
    ownerName: p.owner.displayName,
    words: parseSections(p.sections).reduce((n, s) => n + sectionWords(s.html), 0),
    dueAt: p.dueAt?.toISOString() ?? null,
    score: p.healthReports[0]?.score ?? null,
    openComments: p._count.comments,
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** Papers the user owns or is a member of (co-author, supervisor), newest first. */
export async function listMyPapers(userId: string): Promise<{ own: PaperListItem[]; shared: PaperListItem[]; supervising: PaperListItem[] }> {
  const [own, memberships] = await Promise.all([
    prisma.researchPaper.findMany({ where: { ownerId: userId }, orderBy: { updatedAt: "desc" }, include: LIST_INCLUDE, take: 200 }),
    prisma.paperMember.findMany({ where: { userId }, select: { role: true, paper: { include: LIST_INCLUDE } }, take: 300 }),
  ]);
  const shared: PaperListItem[] = [];
  const supervising: PaperListItem[] = [];
  for (const m of memberships) {
    if (!isMemberRole(m.role)) continue;
    const item = listItem(m.paper, m.role);
    (m.role === "coauthor" ? shared : supervising).push(item);
  }
  const byDate = (a: PaperListItem, b: PaperListItem) => b.updatedAt.localeCompare(a.updatedAt);
  return { own: own.map((p) => listItem(p, "owner")), shared: shared.sort(byDate), supervising: supervising.sort(byDate) };
}

/** The cohort view for an institution's editors and admins: every paper started in it (metadata only). */
export async function cohortPapers(institutionId: string): Promise<(PaperListItem & { supervisors: string[] })[]> {
  const rows = await prisma.researchPaper.findMany({
    where: { institutionId },
    orderBy: { updatedAt: "desc" },
    take: 500,
    include: { ...LIST_INCLUDE, members: { where: { role: { in: ["supervisor", "co_supervisor"] } }, select: { user: { select: { displayName: true } } } } },
  });
  return rows.map((p) => ({ ...listItem(p, "institution"), supervisors: p.members.map((m) => m.user.displayName) }));
}

// ---------------------------------------------------------------------------
// Creating and saving
// ---------------------------------------------------------------------------

export async function createPaper(userId: string, input: { templateId: unknown; title: unknown }): Promise<R<{ id: string }>> {
  if (!isTemplateId(input.templateId)) return fail("Choose a template.");
  const template = templateById(input.templateId);
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 300) : "";
  const membership = await findMembership(userId);
  const count = await prisma.researchPaper.count({ where: { ownerId: userId } });
  if (count >= 200) return fail("You have 200 papers already. Delete one you no longer need first.");
  const paper = await prisma.researchPaper.create({
    data: {
      ownerId: userId,
      institutionId: membership?.institution.id ?? null,
      title,
      paperType: template.id,
      sections: startingSections(template) as unknown as Prisma.InputJsonValue,
      figures: [],
    },
    select: { id: true },
  });
  return { ok: true, id: paper.id };
}

const LABEL_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Clean figures from the browser; null when they're not an array. */
export function sanitizeFigures(raw: unknown): PaperFigure[] | null {
  if (!Array.isArray(raw)) return null;
  const out: PaperFigure[] = [];
  const labels = new Set<string>();
  for (const f of raw.slice(0, 60)) {
    if (!f || typeof f !== "object") continue;
    const o = f as Record<string, unknown>;
    const label = typeof o.label === "string" ? o.label.trim() : "";
    if (!LABEL_RE.test(label) || labels.has(label)) continue;
    labels.add(label);
    const kind = o.kind === "table" ? "table" : "figure";
    const fig: PaperFigure = {
      id: typeof o.id === "string" && o.id.length <= 40 ? o.id : randomBytes(6).toString("hex"),
      kind,
      label,
      caption: typeof o.caption === "string" ? o.caption.slice(0, 600) : "",
    };
    if (typeof o.source === "string" && o.source.trim()) fig.source = o.source.slice(0, 300);
    if (kind === "figure" && typeof o.imageUrl === "string" && /^(https?:\/\/|\/uploads\/)/i.test(o.imageUrl)) fig.imageUrl = o.imageUrl.slice(0, 1000);
    if (kind === "table" && Array.isArray(o.rows)) {
      fig.rows = o.rows.slice(0, 60).map((r) => (Array.isArray(r) ? r.slice(0, 12).map((c) => (typeof c === "string" ? c.slice(0, 300) : String(c ?? "").slice(0, 300))) : []));
    }
    out.push(fig);
  }
  return out;
}

/** The writing itself: title, abstract, keywords, sections, figures. Owners and co-authors. */
export async function savePaperContent(
  userId: string,
  paperId: string,
  input: { title?: unknown; abstract?: unknown; keywords?: unknown; sections?: unknown; figures?: unknown },
): Promise<R<{ updatedAt: string }>> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const before = (await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { title: true, abstract: true, keywords: true, sections: true, figures: true } }))!;
  const data: Prisma.ResearchPaperUpdateInput = {};
  if (typeof input.title === "string") data.title = input.title.replace(/\s+/g, " ").trim().slice(0, 300);
  if (typeof input.abstract === "string") data.abstract = input.abstract.slice(0, 6000);
  if (Array.isArray(input.keywords)) {
    data.keywords = [...new Set(input.keywords.filter((k): k is string => typeof k === "string").map((k) => k.replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean))].slice(0, 12);
  }
  if (input.sections !== undefined) {
    if (!Array.isArray(input.sections)) return fail("The sections couldn't be read.");
    const current = parseSections(before.sections);
    const incoming = new Map((input.sections as unknown[]).map((s) => [String((s as { id?: unknown })?.id ?? ""), s as Record<string, unknown>]));
    // Section ids and order come from the paper; only the text (and headings of custom sections) change here.
    const next = current.map((s) => {
      const inc = incoming.get(s.id);
      if (!inc) return s;
      return { id: s.id, heading: typeof inc.heading === "string" && inc.heading.trim() ? inc.heading.trim().slice(0, 120) : s.heading, html: typeof inc.html === "string" ? sanitizeSectionHtml(inc.html) : s.html };
    });
    const total = next.reduce((n, s) => n + s.html.length, 0);
    if (total > 1_500_000) return fail("The paper is too long to save. Move appendices into supporting files.");
    data.sections = next as unknown as Prisma.InputJsonValue;
  }
  if (input.figures !== undefined) {
    const figs = sanitizeFigures(input.figures);
    if (!figs) return fail("The figures couldn't be read.");
    data.figures = figs as unknown as Prisma.InputJsonValue;
  }
  // Autosave runs even when nothing changed; only a real change ends a supervisor's approval.
  const changed = (Object.keys(data) as (keyof typeof before)[]).some((k) => !sameJson(data[k], before[k]));
  const saved = await prisma.researchPaper.update({ where: { id: paperId }, data, select: { updatedAt: true } });
  if (changed) await approvalLapses(paperId);
  return { ok: true, updatedAt: saved.updatedAt.toISOString() };
}

/**
 * A supervisor's approval covers the paper they saw. Once anything that gets published changes, a supervised paper
 * goes back to draft and has to be approved again (the Publish tab then shows the approval as missing).
 */
export async function approvalLapses(paperId: string): Promise<void> {
  await prisma.researchPaper.updateMany({
    where: { id: paperId, status: { in: ["approved", "sent"] }, members: { some: { role: { in: ["supervisor", "co_supervisor"] } } } },
    data: { status: "draft" },
  });
}

/** Add, rename, move or delete a section (owners and co-authors). Template sections can be renamed but not deleted. */
export async function changeSections(userId: string, paperId: string, op: { kind: "add"; heading: unknown; after?: unknown } | { kind: "delete"; id: unknown } | { kind: "move"; id: unknown; dir: unknown }): Promise<R> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { sections: true, paperType: true } });
  const sections = parseSections(p!.sections);
  const templateIds = new Set(templateById(p!.paperType).sections.map((s) => s.id));
  if (op.kind === "add") {
    const heading = typeof op.heading === "string" ? op.heading.trim().slice(0, 120) : "";
    if (!heading) return fail("Name the section.");
    if (sections.length >= 30) return fail("A paper can have up to 30 sections.");
    const at = typeof op.after === "string" ? sections.findIndex((s) => s.id === op.after) + 1 : sections.length;
    sections.splice(at > 0 ? at : sections.length, 0, { id: `custom_${randomBytes(4).toString("hex")}`, heading, html: "" });
  } else {
    const i = sections.findIndex((s) => s.id === op.id);
    if (i < 0) return fail("Section not found.");
    if (op.kind === "delete") {
      if (templateIds.has(sections[i].id)) return fail("Template sections can't be deleted; leave it empty or rename it.");
      sections.splice(i, 1);
    } else {
      const j = op.dir === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= sections.length) return { ok: true };
      [sections[i], sections[j]] = [sections[j], sections[i]];
    }
  }
  await prisma.researchPaper.update({ where: { id: paperId }, data: { sections: sections as unknown as Prisma.InputJsonValue } });
  await approvalLapses(paperId);
  return { ok: true };
}

/** Citation style, licence, embargo (the author only). */
export async function savePaperSettings(userId: string, paperId: string, input: { citationStyle?: unknown; license?: unknown; embargoUntil?: unknown }): Promise<R> {
  const access = await paperFor(userId, paperId, "manage_people");
  if (!access.ok) return access;
  const data: Prisma.ResearchPaperUpdateInput = {};
  if (input.citationStyle !== undefined) {
    if (!isCitationStyle(input.citationStyle)) return fail("Choose a citation style.");
    data.citationStyle = input.citationStyle;
  }
  if (input.license !== undefined) {
    if (typeof input.license !== "string" || !isLicenseCode(input.license)) return fail("Choose a licence.");
    data.license = input.license;
  }
  if (input.embargoUntil !== undefined) {
    if (input.embargoUntil === null || input.embargoUntil === "") data.embargoUntil = null;
    else {
      const d = new Date(String(input.embargoUntil));
      if (Number.isNaN(d.getTime())) return fail("Enter a valid embargo date.");
      if (d.getTime() > Date.now() + 5 * 366 * 24 * 3600_000) return fail("An embargo can last up to five years.");
      data.embargoUntil = d;
    }
  }
  await prisma.researchPaper.update({ where: { id: paperId }, data });
  return { ok: true };
}

export async function deletePaper(userId: string, paperId: string): Promise<R> {
  const access = await paperFor(userId, paperId, "delete");
  if (!access.ok) return access;
  const files = await prisma.paperFile.findMany({ where: { paperId }, select: { url: true } });
  await prisma.researchPaper.delete({ where: { id: paperId } });
  // The rows go with the paper (cascade); the stored files have to be removed too.
  await Promise.all(files.map((f) => removeStoredFile(f.url)));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

async function takenKeys(paperId: string): Promise<Set<string>> {
  const rows = await prisma.paperReference.findMany({ where: { paperId }, select: { key: true } });
  return new Set(rows.map((r) => r.key));
}

export async function addReference(userId: string, paperId: string, raw: unknown, wantedKey?: unknown): Promise<R<{ key: string }>> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const data = sanitizeRef(raw);
  if (!data) return fail("A reference needs at least a title.");
  const taken = await takenKeys(paperId);
  if (taken.size >= 500) return fail("A paper can have up to 500 references.");
  if (data.doi) {
    const dup = await prisma.paperReference.findFirst({ where: { paperId, data: { path: ["doi"], equals: data.doi } }, select: { key: true } });
    if (dup) return fail(`That DOI is already in your list as ${dup.key}.`);
  }
  const key = isCiteKey(wantedKey) && !taken.has(wantedKey) ? wantedKey : makeCiteKey(data, taken);
  await prisma.paperReference.create({ data: { paperId, key, data: data as unknown as Prisma.InputJsonValue } });
  await approvalLapses(paperId);
  return { ok: true, key };
}

export async function updateReference(userId: string, paperId: string, refId: unknown, raw: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const data = sanitizeRef(raw);
  if (!data) return fail("A reference needs at least a title.");
  const ref = await prisma.paperReference.findFirst({ where: { id: String(refId), paperId }, select: { id: true, data: true } });
  if (!ref) return fail("Reference not found.");
  const doiChanged = (ref.data as { doi?: string } | null)?.doi !== data.doi;
  await prisma.paperReference.update({ where: { id: ref.id }, data: { data: data as unknown as Prisma.InputJsonValue, ...(doiChanged ? { doiStatus: null, retracted: false, checkedAt: null } : {}) } });
  if (!sameJson(ref.data, data)) await approvalLapses(paperId);
  return { ok: true };
}

export async function deleteReference(userId: string, paperId: string, refId: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const gone = await prisma.paperReference.deleteMany({ where: { id: String(refId), paperId } });
  if (gone.count) await approvalLapses(paperId);
  return { ok: true };
}

/** Import a BibTeX, RIS or CSL-JSON export. Keys from the file are kept when free; DOIs already listed are skipped. */
export async function importReferences(userId: string, paperId: string, text: unknown): Promise<R<{ added: number; skipped: number; format: string }>> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  if (typeof text !== "string" || !text.trim()) return fail("Paste or upload a reference file.");
  if (text.length > 2_000_000) return fail("That file is too large (2 MB at most).");
  const parsed = parseReferenceFile(text);
  if (!parsed.format) return fail("That doesn't look like BibTeX, RIS or CSL-JSON. Export your library in one of those formats and try again.");
  const taken = await takenKeys(paperId);
  const existing = await prisma.paperReference.findMany({ where: { paperId }, select: { data: true } });
  const dois = new Set(existing.map((r) => (r.data as { doi?: string } | null)?.doi).filter(Boolean));
  let added = 0;
  let skipped = 0;
  const rows: Prisma.PaperReferenceCreateManyInput[] = [];
  for (const item of parsed.items) {
    if (taken.size >= 500) break;
    if (item.data.doi && dois.has(item.data.doi)) {
      skipped++;
      continue;
    }
    const key = isCiteKey(item.key) && !taken.has(item.key) ? item.key : makeCiteKey(item.data, taken);
    taken.add(key);
    if (item.data.doi) dois.add(item.data.doi);
    rows.push({ paperId, key, data: item.data as unknown as Prisma.InputJsonValue });
    added++;
  }
  if (rows.length) {
    await prisma.paperReference.createMany({ data: rows, skipDuplicates: true });
    await approvalLapses(paperId);
  }
  return { ok: true, added, skipped, format: parsed.format };
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

async function snapshotOf(paperId: string) {
  const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { title: true, abstract: true, keywords: true, sections: true, figures: true, references: { select: { key: true, data: true } } } });
  const sections = parseSections(p!.sections);
  return {
    snapshot: { title: p!.title, abstract: p!.abstract, keywords: p!.keywords, sections, figures: p!.figures, references: p!.references },
    words: sections.reduce((n, s) => n + sectionWords(s.html), 0),
  };
}

export async function saveVersion(userId: string, paperId: string, label: unknown): Promise<R<{ number: number }>> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  return createVersion(userId, paperId, typeof label === "string" ? label.trim().slice(0, 120) || null : null);
}

async function createVersion(userId: string, paperId: string, label: string | null): Promise<R<{ number: number }>> {
  const last = await prisma.paperVersion.findFirst({ where: { paperId }, orderBy: { number: "desc" }, select: { number: true } });
  const count = await prisma.paperVersion.count({ where: { paperId } });
  if (count >= 100) {
    // keep the newest 99 plus labelled ones: drop the oldest unlabelled version
    const oldest = await prisma.paperVersion.findFirst({ where: { paperId, label: null }, orderBy: { number: "asc" }, select: { id: true } });
    if (oldest) await prisma.paperVersion.delete({ where: { id: oldest.id } });
    else return fail("This paper has 100 named versions. Delete some before saving another.");
  }
  const { snapshot, words } = await snapshotOf(paperId);
  const number = (last?.number ?? 0) + 1;
  await prisma.paperVersion.create({ data: { paperId, number, label, snapshot: snapshot as unknown as Prisma.InputJsonValue, words, createdById: userId } });
  return { ok: true, number };
}

/** Put an older version back. The current text is saved as a version first, so nothing is lost. */
export async function restoreVersion(userId: string, paperId: string, versionId: unknown): Promise<R<{ number: number }>> {
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const v = await prisma.paperVersion.findFirst({ where: { id: String(versionId), paperId } });
  if (!v) return fail("Version not found.");
  const saved = await createVersion(userId, paperId, `Before restoring version ${v.number}`);
  if (!saved.ok) return saved;
  const snap = v.snapshot as { title?: string; abstract?: string; keywords?: string[]; sections?: unknown; figures?: unknown; references?: { key: string; data: unknown }[] };
  const sections = parseSections((snap.sections ?? []) as Prisma.JsonValue).map((s) => ({ ...s, html: sanitizeSectionHtml(s.html) }));
  const refs = (snap.references ?? []).map((r) => ({ key: r.key, data: sanitizeRef(r.data) })).filter((r): r is { key: string; data: RefData } => r.data !== null && isCiteKey(r.key));
  await prisma.$transaction([
    prisma.researchPaper.update({
      where: { id: paperId },
      data: {
        title: snap.title ?? "",
        abstract: snap.abstract ?? "",
        keywords: snap.keywords ?? [],
        sections: sections as unknown as Prisma.InputJsonValue,
        figures: (sanitizeFigures(snap.figures) ?? []) as unknown as Prisma.InputJsonValue,
      },
    }),
    prisma.paperReference.deleteMany({ where: { paperId } }),
    prisma.paperReference.createMany({ data: refs.map((r) => ({ paperId, key: r.key, data: r.data as unknown as Prisma.InputJsonValue })), skipDuplicates: true }),
  ]);
  await approvalLapses(paperId);
  return { ok: true, number: v.number };
}

export async function versionSnapshot(userId: string, paperId: string, versionId: string) {
  const access = await paperFor(userId, paperId, "view");
  if (!access.ok) return null;
  const v = await prisma.paperVersion.findFirst({ where: { id: versionId, paperId } });
  return v ? { number: v.number, label: v.label, createdAt: v.createdAt.toISOString(), snapshot: v.snapshot } : null;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** Emails that found no one: 10 an hour per person (lib/keyThrottle), shared with adding circle members. */
export const emailLookups = new KeyThrottle("research-email-lookup", 10, 60 * 60_000);
export const CANT_ADD = "We couldn't add that person. Check the email is the one their Lens account uses, or ask them to sign up first.";

/**
 * Supervisors come from the paper's institution (staff, editors, admins, owners), picked from the list by id; co-authors
 * can be any Lens account, added by email. An email that finds nobody gets the same answer as one that can't be added,
 * and each person may only miss a few times an hour, so the form can't be used to test which emails have accounts.
 */
export async function addMember(userId: string, paperId: string, input: { email?: unknown; userId?: unknown; role: unknown }): Promise<R<{ name: string }>> {
  const access = await paperFor(userId, paperId, "manage_people");
  if (!access.ok) return access;
  if (!isMemberRole(input.role)) return fail("Choose a role.");
  let user: { id: string; displayName: string; suspended: boolean } | null;
  if (input.role !== "coauthor" && typeof input.userId === "string" && input.userId) {
    user = await prisma.user.findUnique({ where: { id: input.userId.slice(0, 100) }, select: { id: true, displayName: true, suspended: true } });
  } else {
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase().slice(0, 254) : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter their email address.");
    if (emailLookups.retryAfter(userId) > 0) return fail("Too many emails that couldn't be added. Try again in a little while.");
    user = await prisma.user.findUnique({ where: { email }, select: { id: true, displayName: true, suspended: true } });
    if (!user || user.suspended) emailLookups.fail(userId);
  }
  if (!user || user.suspended) return fail(CANT_ADD);
  if (user.id === access.paper.ownerId) return fail("That's the paper's author.");
  const count = await prisma.paperMember.count({ where: { paperId } });
  if (count >= 20) return fail("A paper can have up to 20 co-authors and supervisors.");
  if (input.role !== "coauthor") {
    if (!access.paper.institutionId) return fail("Supervisors are chosen from your institution. This paper wasn't started in a Lens Academic institution.");
    const m = await findMembership(user.id);
    if (!m || m.institution.id !== access.paper.institutionId || m.role === "student") return fail("A supervisor must be a staff member of your institution on Lens Academic.");
  }
  await prisma.paperMember.upsert({
    where: { paperId_userId: { paperId, userId: user.id } },
    update: { role: input.role },
    create: { paperId, userId: user.id, role: input.role, invitedById: userId },
  });
  const what = input.role === "coauthor" ? "a co-author" : input.role === "supervisor" ? "the supervisor" : "a co-supervisor";
  await notify([user.id], `You were added as ${what} of "${access.paper.title || "an untitled paper"}" in the Research Studio.`);
  return { ok: true, name: user.displayName };
}

export async function removeMember(userId: string, paperId: string, memberUserId: unknown): Promise<R> {
  const self = memberUserId === userId;
  const access = await paperFor(userId, paperId, self ? "view" : "manage_people");
  if (!access.ok) return access;
  const target = await prisma.paperMember.findUnique({ where: { paperId_userId: { paperId, userId: String(memberUserId) } }, select: { role: true } });
  if (!target) return { ok: true };
  const supervising = target.role === "supervisor" || target.role === "co_supervisor";
  if (supervising && !self) {
    // Otherwise removing the supervisor would also remove the need for their approval mid-review.
    const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { status: true } });
    if (p && (p.status === "in_review" || p.status === "approved" || p.status === "sent")) {
      return fail("A supervisor can't be removed while the paper is with them or approved. Ask them to return the paper first, or to leave it themselves.");
    }
  }
  await prisma.paperMember.deleteMany({ where: { paperId, userId: String(memberUserId) } });
  if (supervising && !self) await notify([String(memberUserId)], `You were removed as a supervisor of "${access.paper.title || "an untitled paper"}" in the Research Studio.`);
  return { ok: true };
}

/** Supervisors in the author's institution, for the picker: names and roles only, never their email addresses. */
export async function supervisorOptions(userId: string): Promise<{ id: string; name: string; role: string }[]> {
  const m = await findMembership(userId);
  if (!m) return [];
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId: m.institution.id, removedAt: null, role: { in: ["owner", "admin", "editor", "lecturer", "staff"] }, userId: { not: userId } },
    select: { role: true, userId: true, user: { select: { displayName: true } } },
    orderBy: { user: { displayName: "asc" } },
    take: 300,
  });
  return rows.map((r) => ({ id: r.userId, name: r.user.displayName, role: r.role }));
}

// ---------------------------------------------------------------------------
// Comments and suggested edits
// ---------------------------------------------------------------------------

export async function addComment(userId: string, paperId: string, input: { sectionId?: unknown; quote?: unknown; suggestion?: unknown; body?: unknown; parentId?: unknown }): Promise<R> {
  const access = await paperFor(userId, paperId, "comment");
  if (!access.ok) return access;
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 4000) : "";
  const suggestion = typeof input.suggestion === "string" && input.suggestion.trim() ? input.suggestion.slice(0, 4000) : null;
  const quote = typeof input.quote === "string" && input.quote.trim() ? input.quote.trim().slice(0, 2000) : null;
  if (!body && !suggestion) return fail("Write a comment.");
  if (suggestion && !quote) return fail("A suggested edit needs the text it replaces.");
  let parentId: string | null = null;
  if (typeof input.parentId === "string" && input.parentId) {
    const parent = await prisma.paperComment.findFirst({ where: { id: input.parentId, paperId }, select: { id: true } });
    if (!parent) return fail("That comment is gone.");
    parentId = parent.id;
  }
  const sectionId = typeof input.sectionId === "string" ? input.sectionId.slice(0, 60) : null;
  const count = await prisma.paperComment.count({ where: { paperId } });
  if (count >= 2000) return fail("This paper has too many comments. Resolve and delete old ones first.");
  await prisma.paperComment.create({ data: { paperId, authorId: userId, sectionId, quote, suggestion, body: body || "Suggested edit", parentId } });
  // Tell the other side: the author and co-authors hear from supervisors, and supervisors from the author.
  const others = [access.paper.ownerId, ...(await peopleOf(paperId, ["coauthor", "supervisor", "co_supervisor"]))].filter((id) => id !== userId);
  await notify(others, `New ${suggestion ? "suggested edit" : "comment"} on "${access.paper.title || "an untitled paper"}".`);
  return { ok: true };
}

function escText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Replace the first occurrence of `quote` (plain text) in the editor HTML with `suggestion`. Null when not found. */
export function applySuggestionToHtml(html: string, quote: string, suggestion: string): string | null {
  const target = escText(quote);
  const parts = html.split(/(<[^>]*>)/);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith("<")) continue;
    const at = parts[i].indexOf(target);
    if (at >= 0) {
      parts[i] = parts[i].slice(0, at) + escText(suggestion) + parts[i].slice(at + target.length);
      return parts.join("");
    }
  }
  return null;
}

/**
 * Resolve, accept or decline a comment. Accepting a suggested edit puts it into the text (the author or a co-author);
 * supervisors and the comment's own author may resolve.
 */
export async function setCommentStatus(userId: string, paperId: string, commentId: unknown, status: unknown): Promise<R> {
  if (status !== "resolved" && status !== "accepted" && status !== "declined" && status !== "open") return fail("Unknown action.");
  const access = await paperFor(userId, paperId, "comment");
  if (!access.ok) return access;
  const c = await prisma.paperComment.findFirst({ where: { id: String(commentId), paperId } });
  if (!c) return fail("Comment not found.");
  const canEdit = paperCan(access.role, "edit");
  if ((status === "accepted" || status === "declined") && !canEdit) return fail("Only the paper's authors accept or decline suggested edits.");
  if (status === "accepted") {
    if (!c.suggestion || !c.quote) return fail("This comment has no suggested edit.");
    const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { sections: true } });
    const sections = parseSections(p!.sections);
    const order = c.sectionId ? [...sections.filter((s) => s.id === c.sectionId), ...sections.filter((s) => s.id !== c.sectionId)] : sections;
    let applied = false;
    for (const s of order) {
      const next = applySuggestionToHtml(s.html, c.quote, c.suggestion);
      if (next !== null) {
        s.html = sanitizeSectionHtml(next);
        applied = true;
        break;
      }
    }
    if (!applied) return fail("The quoted text isn't in the paper any more (it may have been edited). Make the change by hand, then resolve the comment.");
    await prisma.researchPaper.update({ where: { id: paperId }, data: { sections: sections as unknown as Prisma.InputJsonValue } });
    await approvalLapses(paperId);
  }
  await prisma.paperComment.update({
    where: { id: c.id },
    data: status === "open" ? { status, resolvedAt: null, resolvedById: null } : { status, resolvedAt: new Date(), resolvedById: userId },
  });
  return { ok: true };
}

export async function deleteComment(userId: string, paperId: string, commentId: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "comment");
  if (!access.ok) return access;
  const c = await prisma.paperComment.findFirst({ where: { id: String(commentId), paperId }, select: { id: true, authorId: true } });
  if (!c) return fail("Comment not found.");
  if (c.authorId !== userId) return fail("You can only delete your own comments.");
  await prisma.paperComment.deleteMany({ where: { OR: [{ id: c.id }, { parentId: c.id }] } });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Supervision
// ---------------------------------------------------------------------------

/** The author sends the paper to their supervisors. The AI use declaration must be made first. */
export async function requestSupervisorReview(userId: string, paperId: string): Promise<R> {
  const access = await paperFor(userId, paperId, "publish");
  if (!access.ok) return access;
  const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { aiDeclaredAt: true, status: true } });
  const supervisors = await peopleOf(paperId, ["supervisor", "co_supervisor"]);
  if (!supervisors.length) return fail("Add a supervisor first (People tab).");
  if (!p!.aiDeclaredAt) return fail("Complete the AI use declaration first (AI declaration tab).");
  if (p!.status === "in_review") return fail("The paper is already with your supervisor.");
  if (p!.status === "sent") return fail("The paper has already been sent to publishing.");
  // Claimed on the status read above, so a double click doesn't notify the supervisors twice.
  const claimed = await prisma.researchPaper.updateMany({ where: { id: paperId, status: p!.status }, data: { status: "in_review" } });
  if (claimed.count === 0) return fail("The paper changed meanwhile. Reload the page.");
  await createVersion(userId, paperId, "Sent to supervisor");
  await notify(supervisors, `"${access.paper.title || "A paper"}" is ready for your review in the Research Studio.`);
  return { ok: true };
}

/** A supervisor approves the paper or returns it to the author with a note. */
export async function supervisorDecision(userId: string, paperId: string, input: { decision: unknown; note?: unknown }): Promise<R> {
  const access = await paperFor(userId, paperId, "supervise");
  if (!access.ok) return access;
  if (input.decision !== "approve" && input.decision !== "return") return fail("Choose approve or return.");
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 4000) : "";
  if (input.decision === "return" && !note) return fail("Say what needs to change.");
  // Only a paper the author sent for review can be decided (a draft can't be approved straight away), and only once.
  const decided = await prisma.researchPaper.updateMany({
    where: { id: paperId, status: "in_review" },
    data: { status: input.decision === "approve" ? "approved" : "draft" },
  });
  if (decided.count === 0) return fail("This paper isn't waiting for your review. The author sends it to you when it's ready.");
  if (note) await prisma.paperComment.create({ data: { paperId, authorId: userId, body: `${input.decision === "approve" ? "Approved" : "Returned for changes"}: ${note}` } });
  const authors = [access.paper.ownerId, ...(await peopleOf(paperId, ["coauthor"]))];
  await notify(authors, input.decision === "approve" ? `Your supervisor approved "${access.paper.title || "your paper"}".` : `Your supervisor returned "${access.paper.title || "your paper"}" with changes to make.`);
  return { ok: true };
}

export async function setDueDate(userId: string, paperId: string, due: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "supervise");
  if (!access.ok) return access;
  let dueAt: Date | null = null;
  if (due) {
    dueAt = new Date(String(due));
    if (Number.isNaN(dueAt.getTime())) return fail("Enter a valid date.");
  }
  await prisma.researchPaper.update({ where: { id: paperId }, data: { dueAt, reminderSentAt: null } });
  if (dueAt) await notify([access.paper.ownerId], `Due date set for "${access.paper.title || "your paper"}": ${dueAt.toISOString().slice(0, 10)}.`);
  return { ok: true };
}

export const REMINDER_DAYS = 3;

/** Remind authors of papers due within three days (once per due date). Cheap enough to run on each Studio visit. */
export async function sendDueReminders(now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + REMINDER_DAYS * 24 * 3600_000);
  const due = await prisma.researchPaper.findMany({
    where: { dueAt: { gte: now, lte: soon }, reminderSentAt: null, status: { in: ["draft", "in_review"] } },
    select: { id: true, ownerId: true, title: true, dueAt: true },
    take: 200,
  });
  for (const p of due) {
    const claimed = await prisma.researchPaper.updateMany({ where: { id: p.id, reminderSentAt: null }, data: { reminderSentAt: now } });
    if (claimed.count) await notify([p.ownerId], `Reminder: "${p.title || "your paper"}" is due on ${p.dueAt!.toISOString().slice(0, 10)}.`);
  }
  return due.length;
}

// ---------------------------------------------------------------------------
// Integrity
// ---------------------------------------------------------------------------

export async function saveAiStatement(userId: string, paperId: string, statement: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "publish");
  if (!access.ok) return access;
  const text = typeof statement === "string" ? statement.trim().slice(0, 3000) : "";
  if (text.length < 20) return fail("Describe in a sentence or two how you used AI, or that you didn't.");
  await prisma.researchPaper.update({ where: { id: paperId }, data: { aiStatement: text, aiDeclaredAt: new Date() } });
  await approvalLapses(paperId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Awards
// ---------------------------------------------------------------------------

/** An institution owner or admin marks a paper (e.g. "Best student paper 2026"), or clears it. */
export async function setAward(userId: string, paperId: string, award: unknown): Promise<R> {
  const paper = await prisma.researchPaper.findUnique({ where: { id: String(paperId) }, select: { id: true, institutionId: true, ownerId: true, title: true } });
  if (!paper?.institutionId) return fail("Paper not found.");
  const m = await findMembership(userId);
  if (!m || m.institution.id !== paper.institutionId || (m.role !== "owner" && m.role !== "admin")) return fail("Only the institution's owner or admins give awards.");
  const text = typeof award === "string" ? award.trim().slice(0, 120) : "";
  await prisma.researchPaper.update({ where: { id: paper.id }, data: text ? { award: text, awardedAt: new Date() } : { award: null, awardedAt: null } });
  if (text) await notify([paper.ownerId], `Congratulations: "${paper.title || "your paper"}" received the award "${text}" from ${m.institution.name}.`);
  return { ok: true };
}

