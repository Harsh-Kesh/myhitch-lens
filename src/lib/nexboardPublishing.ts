import "server-only";

import type { AdBookingStatus, Prisma } from "@/generated/prisma/client";

import { AD_CATALOG, bookableIssues, isAdFormat, issueLabel } from "@/lib/adCatalog";
import { spaceByFormat } from "@/lib/adBookings";
import { notCompanyArticle } from "@/lib/companyArticles";
import { approveSubmission, decideAdvertisement, returnSubmission, revisionNote, type Decision } from "@/lib/editorialDecisions";
import { getPlanCode } from "@/lib/entitlements";
import { REVIEW_ITEM_SELECT, reviewItemOf } from "@/lib/nexboardReview";
import { prisma } from "@/lib/prisma";
import { reallocateAd } from "@/lib/publicationOrders";
import { isPublishTier, tierEntitlements } from "@/lib/publishPackages";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";
import { appBaseUrl } from "@/lib/stripe";

/**
 * MYHitch NexBoard's approval of articles before they are published and of advertisements before they are paid for
 * (NexBoard plan 13zz74, docs/NEXBOARD_PAY_PER_PUBLICATION.md). The decisions themselves are lib/editorialDecisions.ts.
 */

// ponytail: the oldest 200; NexBoard decides these and the next ones appear (meta.total says how many wait in all).
const MAX_ROWS = 200;

// --- Articles before publication ----------------------------------------------------------------------------------

export const APPROVAL_STATUSES = ["in_review", "awaiting_payment"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

const approvalWhere = (status: ApprovalStatus): Prisma.ArticleWhereInput =>
  status === "in_review"
    ? { status: "in_review", ...notCompanyArticle }
    : { status: "approved", publishFeeCents: { gt: 0 }, publicationOrders: { none: { status: "paid" } }, ...notCompanyArticle };

/** Articles waiting for a decision, or approved and waiting for their author to pay (contract lens_article_approvals_v1). */
export async function articleApprovals(status: ApprovalStatus) {
  const where = approvalWhere(status);
  const [rows, total] = await Promise.all([
    prisma.article.findMany({
      where,
      orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
      take: MAX_ROWS,
      select: { ...REVIEW_ITEM_SELECT, submittedAt: true, createdAt: true, scheduledAt: true, destination: true },
    }),
    prisma.article.count({ where }),
  ]);
  const base = appBaseUrl();
  const items = rows.map((r) => {
    const checks = reviewItemOf(r);
    const tier = isPublishTier(r.publishTier) ? r.publishTier : null;
    const limits = tier ? tierEntitlements(tier) : null;
    const o = checks.originality;
    return {
      id: r.id,
      title: r.title,
      summary: r.summary,
      contentType: r.contentType,
      status,
      destination: r.destination,
      submittedAt: (r.submittedAt ?? r.createdAt).toISOString(),
      publishAt: r.scheduledAt?.toISOString() ?? null,
      author: { id: r.author.id, displayName: r.author.displayName, suspended: r.author.suspended },
      package: tier && limits ? { tier, feeCents: r.publishFeeCents ?? 0, magazinePages: { from: limits.magazineRange.from, to: limits.magazineRange.to }, maxPages: limits.maxPagesPerArticle } : null,
      originality: o ? { state: o.state, plagiarismPercent: o.plagiarismPercent, aiPercent: o.aiPercent, passed: o.passed } : null,
      url: `${base}/editorial?article=${encodeURIComponent(r.id)}`,
      // the same fields the published review queue sends, so NexBoard runs the same checks before publication as after
      checks,
    };
  });
  return { items, total };
}

export type ApiAnswer = { status: number; body: Record<string, unknown> };
const refused = (r: { error: string; missing?: true }): ApiAnswer => ({ status: r.missing ? 404 : 409, body: { error: r.error } });

/** NexBoard's decision on a submission. Repeating the decision an article already has answers 200 with notified: false. */
export async function decideArticleForNexboard(id: string, decision: Decision, reasons: string[], publishAt?: Date): Promise<ApiAnswer> {
  const note = reasons.join(" ");
  const r = decision === "approve" ? await approveSubmission(id, NEXBOARD_ACTOR, publishAt) : await returnSubmission(id, NEXBOARD_ACTOR, decision, note);
  if (!("error" in r)) return { status: 200, body: { ok: true, id, status: r.status, awaitingPayment: r.status === "approved", notified: true } };
  if (r.missing) return refused(r);

  const now = await prisma.article.findUnique({ where: { id }, select: { status: true, revisions: { orderBy: { createdAt: "desc" }, take: 1, select: { note: true } } } });
  const last = now?.revisions[0]?.note;
  const already =
    decision === "approve"
      ? now?.status === "approved" || now?.status === "scheduled" || now?.status === "published"
      : decision === "reject"
        ? now?.status === "rejected" && last === note
        : now?.status === "changes_requested" && last === revisionNote(NEXBOARD_ACTOR, note);
  return already ? { status: 200, body: { ok: true, id, status: now!.status, awaitingPayment: now!.status === "approved", notified: false } } : refused(r);
}

/** What the read-only preview page shows of a submission, or null. */
export function submissionPreview(id: string) {
  return prisma.article.findUnique({
    where: { id },
    select: { title: true, summary: true, content: true, format: true, contentType: true, category: { select: { name: true } }, author: { select: { displayName: true } } },
  });
}

// --- Advertisements -----------------------------------------------------------------------------------------------

export const AD_STATUSES = ["submitted", "changes_requested", "approved", "booked", "unallocated", "rejected", "withdrawn"] as const satisfies readonly AdBookingStatus[];

/** An address a browser outside Lens can open: uploads are stored as paths on this site. */
const absolute = (url: string | null, base: string) => (url?.startsWith("/") ? `${base}${url}` : url);

/** Advertisement bookings (contract lens_ad_bookings_v1), oldest first. */
export async function adBookingsForNexboard(status: AdBookingStatus | null) {
  const where = status ? { status } : {};
  const [rows, total] = await Promise.all([
    prisma.adBooking.findMany({
      where,
      // the waiting ones are the oldest that matter; a full list keeps the newest
      orderBy: { submittedAt: status ? "asc" : "desc" },
      take: MAX_ROWS,
      include: { orders: { where: { status: { in: ["awaiting", "paid", "refunded"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { status: true, amountCents: true, paidAt: true } } },
    }),
    prisma.adBooking.count({ where }),
  ]);
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const open = bookableIssues(new Date());
  const months = [...new Set([...open.map((i) => i.id), ...rows.map((r) => r.issueMonth)])];
  const [users, plans, spaces] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } }).then((u) => new Map(u.map((x) => [x.id, x.displayName]))),
    Promise.all(userIds.map(async (id) => [id, await getPlanCode(id)] as const)).then((p) => new Map(p)),
    Promise.all(months.map(async (m) => [m, await spaceByFormat(m)] as const)).then((s) => new Map(s)),
  ]);
  const now = Date.now();
  const base = appBaseUrl();
  const items = (status ? rows : [...rows].reverse()).map((b) => ({
    id: b.id,
    format: b.format,
    formatLabel: isAdFormat(b.format) ? AD_CATALOG[b.format].label : b.format,
    issueMonth: b.issueMonth,
    issueLabel: issueLabel(b.issueMonth),
    brand: b.brand,
    headline: b.headline,
    destinationUrl: b.destinationUrl,
    creativeUrl: absolute(b.creativeUrl, base),
    notes: b.notes,
    priceCents: b.priceCents,
    status: b.status,
    holdUntil: b.holdUntil?.toISOString() ?? null,
    holdExpired: b.status === "approved" && (!b.holdUntil || b.holdUntil.getTime() <= now),
    submittedAt: b.submittedAt.toISOString(),
    reviewedAt: b.reviewedAt?.toISOString() ?? null,
    reviewNote: b.reviewNote,
    advertiser: { id: b.userId, displayName: users.get(b.userId) ?? "Unknown", plan: plans.get(b.userId) ?? "free" },
    spaceLeft: isAdFormat(b.format) ? (spaces.get(b.issueMonth)?.[b.format] ?? 0) : 0,
    order: b.orders[0] ? { status: b.orders[0].status, amountCents: b.orders[0].amountCents, paidAt: b.orders[0].paidAt?.toISOString() ?? null } : null,
  }));
  // the issues open for booking and what each still holds, so NexBoard can offer a move
  return { items, total, issues: open.map((i) => ({ ...i, spaceLeft: spaces.get(i.id)! })) };
}

/** NexBoard's decision on an advertisement. Repeating the decision it already has answers 200 with notified: false. */
export async function decideAdForNexboard(id: string, decision: Decision, reasons: string[]): Promise<ApiAnswer> {
  const note = reasons.join(" ");
  const r = await decideAdvertisement(id, NEXBOARD_ACTOR, decision, note);
  if ("error" in r && r.missing) return refused(r);
  const b = await prisma.adBooking.findUnique({ where: { id }, select: { status: true, holdUntil: true, reviewNote: true } });
  const body = { ok: true, id, status: b?.status, holdUntil: b?.holdUntil?.toISOString() ?? null };
  if (!("error" in r)) return { status: 200, body: { ...body, notified: true } };
  const already = decision === "approve" ? b?.status === "approved" || b?.status === "booked" : b?.status === (decision === "reject" ? "rejected" : "changes_requested") && b.reviewNote === note;
  return already ? { status: 200, body: { ...body, notified: false } } : refused(r);
}

/** NexBoard moves a paid advertisement that has no space into another issue. */
export async function reallocateAdForNexboard(id: string, issueMonth: string): Promise<ApiAnswer> {
  const r = await reallocateAd(id, issueMonth);
  if ("error" in r) return refused(r);
  if (r.moved) {
    await prisma.notification.create({ data: { userId: r.userId, type: "system", text: `Your ad for ${r.brand} is booked in the ${issueLabel(issueMonth)} issue. There is nothing more to pay.` } });
    await recordStaffAction(NEXBOARD_ACTOR, "ad.reallocate", { type: "ad_booking", id }, `${r.brand} · to ${issueMonth}`);
  }
  return { status: 200, body: { ok: true, id, status: "booked", issueMonth, notified: r.moved } };
}

// --- The decision body, shared by articles and advertisements -----------------------------------------------------

const MAX_REASONS = 10;
const MAX_REASON = 300;

/** Reads { decision, reasons } (and publishAt for an article); every failed check is listed. */
export function parsePublishingDecision(raw: unknown, withDate: boolean): { ok: true; value: { decision: Decision; reasons: string[]; publishAt?: Date } } | { ok: false; problems: string[] } {
  const body = (raw && typeof raw === "object" ? raw : {}) as { decision?: unknown; reasons?: unknown; publishAt?: unknown };
  const problems: string[] = [];
  const decision = body.decision;
  if (decision !== "approve" && decision !== "request_changes" && decision !== "reject") problems.push('decision must be "approve", "request_changes" or "reject".');
  let reasons: string[] = [];
  if (body.reasons !== undefined && !Array.isArray(body.reasons)) problems.push("reasons must be a list of text.");
  else if (Array.isArray(body.reasons)) {
    if (body.reasons.length > MAX_REASONS) problems.push(`reasons takes at most ${MAX_REASONS} entries.`);
    body.reasons.forEach((r, i) => {
      if (typeof r !== "string") problems.push(`reasons[${i}] must be text.`);
      else if (r.trim().length > MAX_REASON) problems.push(`reasons[${i}] must be at most ${MAX_REASON} characters.`);
    });
    reasons = body.reasons.filter((r): r is string => typeof r === "string").map((r) => r.trim()).filter(Boolean);
  }
  if ((decision === "request_changes" || decision === "reject") && reasons.length === 0) problems.push("Asking for changes or rejecting needs at least one reason.");
  let publishAt: Date | undefined;
  if (body.publishAt !== undefined && body.publishAt !== null) {
    if (!withDate || decision !== "approve") problems.push("publishAt is only for approving an article.");
    else if (typeof body.publishAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(body.publishAt) || Number.isNaN(Date.parse(body.publishAt))) problems.push("publishAt must be an ISO date-time.");
    else publishAt = new Date(body.publishAt);
  }
  return problems.length ? { ok: false, problems } : { ok: true, value: { decision: decision as Decision, reasons, ...(publishAt ? { publishAt } : {}) } };
}
