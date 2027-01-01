import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * The staff audit log: who published, rejected, took down or suspended what, and when. Every staff decision in Lens
 * (editorial, moderation, trust and safety) and every NexBoard decision made through its API key writes one row.
 * Rows are only ever added. Editors and admins read them on Trust & Safety > Staff activity; NexBoard reads them at
 * GET /api/nexboard/audit.
 */

export type StaffAction =
  | "article.publish"
  | "article.schedule"
  | "article.approve_awaiting_payment"
  | "ad.approve"
  | "ad.request_changes"
  | "ad.reject"
  | "ad.reallocate"
  | "article.request_changes"
  | "article.reject"
  | "report.takedown"
  | "report.dismiss"
  | "appeal.reinstate"
  | "appeal.deny"
  | "editorial_appeal.resolve"
  | "editorial_appeal.deny"
  | "user.suspend"
  | "user.unsuspend"
  | "comment.remove"
  | "comment_report.dismiss"
  | "nexboard.article_review"
  | "nexboard.academic_decision"
  | "nexboard.institution_update"
  | "nexboard.invoice_create"
  | "nexboard.exchange_review"
  | "nexboard.business_page_review"
  | "company_magazine.takedown"
  | "nexboard.legal_decision";

export type StaffTarget = "article" | "user" | "ticket" | "comment" | "institution" | "academic_request" | "invoice" | "exchange_opportunity" | "business_magazine_page" | "ad_booking";

export interface StaffActor {
  id: string | null;
  name: string;
  role: string;
}

/** NexBoard acting through its API key: no Lens account behind it. */
export const NEXBOARD_ACTOR: StaffActor = { id: null, name: "NexBoard", role: "nexboard" };

const MAX_SUMMARY = 500;

/** Cuts a summary to a size that suits a log line, on one line. */
export function auditSummary(...parts: (string | null | undefined)[]): string | null {
  const text = parts
    .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .join(" · ");
  if (!text) return null;
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1)}…` : text;
}

/** The signed-in staff member as an actor, with the name on their account (never one sent by the browser). */
export async function staffActor(user: { id: string; role: string }): Promise<StaffActor> {
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { displayName: true } }).catch(() => null);
  return { id: user.id, name: row?.displayName ?? "Unknown", role: user.role };
}

/**
 * Records one staff action, after the action itself succeeded. A failure to write the log is reported to the server
 * log but never undoes or fails the decision the person already made.
 */
export async function recordStaffAction(
  actor: StaffActor,
  action: StaffAction,
  target: { type: StaffTarget; id: string },
  summary?: string | null,
): Promise<void> {
  try {
    await prisma.staffAuditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.name.slice(0, 200),
        actorRole: actor.role.slice(0, 40),
        action,
        targetType: target.type,
        targetId: target.id.slice(0, 200),
        summary: summary ? auditSummary(summary) : null,
      },
    });
  } catch (e) {
    console.error("[staff-audit] could not record", action, target.type, target.id, e instanceof Error ? e.message : e);
  }
}

export interface StaffAuditRow {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string | null;
  createdAt: string;
}

export const AUDIT_PAGE_SIZE = 50;

/** A page of the log, newest first. `before` is the createdAt (ISO) of the last row already shown. */
export async function listStaffActions(opts: { before?: string | null; limit?: number; targetType?: string | null; targetId?: string | null } = {}): Promise<{ rows: StaffAuditRow[]; nextBefore: string | null }> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? AUDIT_PAGE_SIZE), 1), 200);
  const before = opts.before ? new Date(opts.before) : null;
  const rows = await prisma.staffAuditLog.findMany({
    where: {
      ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { lt: before } } : {}),
      ...(opts.targetType ? { targetType: opts.targetType } : {}),
      ...(opts.targetId ? { targetId: opts.targetId } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    rows: page.map((r) => ({
      id: r.id,
      actorName: r.actorName,
      actorRole: r.actorRole,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      summary: r.summary,
      createdAt: r.createdAt.toISOString(),
    })),
    nextBefore: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  };
}
