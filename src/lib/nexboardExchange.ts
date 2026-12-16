import "server-only";

import { revalidatePath } from "next/cache";
import type { ExchangeOpportunityStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isValidAbnChecksum } from "@/lib/abn";
import { resolveAuthorAccount } from "@/lib/authorPaymentAccount";
import { getPlanCode } from "@/lib/entitlements";
import { notifyEditorsOfSubmission } from "@/lib/exchange";
import { REVIEW_ITEM_SELECT, reviewItemOf } from "@/lib/nexboardReview";
import { ABN_COUNTRY } from "@/lib/platformConfig";
import { isEligibleToSubmit } from "@/lib/verification";

/**
 * MYHitch NexBoard's approval of Exchange Hub submissions (contract 13zz11, Part 2). With NEXBOARD_EXCHANGE_GATE on,
 * a new submission is awaiting_approval: NexBoard reads it here with the results of Lens's own submission checks,
 * then approves it (it goes to Lens's editors) or rejects it with reasons (the article goes back to normal review).
 */

export const OPPORTUNITY_STATUSES = [
  "awaiting_approval",
  "open",
  "in_negotiation",
  "agreement_pending",
  "approved",
  "published",
  "rejected",
  "cancelled",
] as const satisfies readonly ExchangeOpportunityStatus[];

const MAX_ROWS = 500;

interface WriterChecks {
  verified: boolean;
  abnRequired: boolean;
  abnValid: boolean;
  payoutsEnabled: boolean | null;
  plan: string | null;
}

/** The results of Lens's submission checks for one writer. No email, ABN, tax or bank details leave Lens. */
async function writerChecks(userId: string): Promise<WriterChecks> {
  const [{ eligible }, profile, account, plan] = await Promise.all([
    isEligibleToSubmit(userId),
    prisma.profile.findUnique({ where: { userId }, select: { country: true, abn: true } }),
    resolveAuthorAccount(userId),
    getPlanCode(userId),
  ]);
  const abnRequired = profile?.country === ABN_COUNTRY;
  return {
    verified: eligible,
    abnRequired,
    abnValid: Boolean(profile?.abn && isValidAbnChecksum(profile.abn)),
    // false when there is no Stripe Connect account or payouts are off; null when Lens cannot tell (Stripe not set up)
    payoutsEnabled: account.ok ? account.payoutsEnabled : account.reason === "not_ready" ? false : null,
    plan: plan === "free" ? null : plan,
  };
}

/** Exchange Hub opportunities for NexBoard, newest first (at most 500), optionally of one status. */
export async function opportunitiesForNexboard(status: ExchangeOpportunityStatus | null) {
  const rows = await prisma.exchangeOpportunity.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: MAX_ROWS,
    select: {
      id: true,
      status: true,
      type: true,
      description: true,
      expectedValue: true,
      closingAt: true,
      brandPlacementNotes: true,
      sponsorAckRequirements: true,
      commercialConditions: true,
      createdAt: true,
      resolvedAt: true,
      nexboardDecidedAt: true,
      authorId: true,
      author: { select: { displayName: true, suspended: true } },
      article: { select: REVIEW_ITEM_SELECT },
    },
  });

  // one set of checks per writer, however many submissions they have
  const checks = new Map<string, Promise<WriterChecks>>();
  const checksOf = (id: string) => {
    if (!checks.has(id)) checks.set(id, writerChecks(id));
    return checks.get(id)!;
  };

  return Promise.all(
    rows.map(async (o) => ({
      id: o.id,
      status: o.status,
      type: o.type,
      description: o.description,
      expectedValue: o.expectedValue != null ? Number(o.expectedValue) : null,
      closingAt: o.closingAt?.toISOString() ?? null,
      brandPlacementNotes: o.brandPlacementNotes,
      sponsorAckRequirements: o.sponsorAckRequirements,
      commercialConditions: o.commercialConditions,
      createdAt: o.createdAt.toISOString(),
      decidedAt: (o.nexboardDecidedAt ?? o.resolvedAt)?.toISOString() ?? null,
      writer: { id: o.authorId, name: o.author.displayName, suspended: o.author.suspended, ...(await checksOf(o.authorId)) },
      article: { ...reviewItemOf(o.article), status: o.article.status },
    })),
  );
}

export type ExchangeDecision =
  | { status: 200; body: { ok: true; id: string; status: ExchangeOpportunityStatus; notified: boolean } }
  | { status: 404 | 409; body: { error: string } };

const NOTE_PREFIX = "MYHitch NexBoard";

function refresh() {
  for (const p of ["/editorial", "/exchange", "/author-dashboard"]) revalidatePath(p);
}

/**
 * Applies NexBoard's decision on one opportunity. Approving is allowed only while it is awaiting_approval; rejecting
 * while it is awaiting_approval or open. Repeating the decision it already has answers 200 without notifying again.
 * The status change is claimed with a conditional update, so two calls at once cannot both notify.
 */
export async function decideOpportunity(id: string, decision: "approved" | "rejected", reasons: string[]): Promise<ExchangeDecision> {
  const opportunity = await prisma.exchangeOpportunity.findUnique({
    where: { id },
    select: { id: true, status: true, nexboardDecidedAt: true, articleId: true, authorId: true, article: { select: { title: true } } },
  });
  if (!opportunity) return { status: 404, body: { error: "Opportunity not found." } };
  const now = new Date();
  const title = opportunity.article.title || "Untitled article";
  const done = (status: ExchangeOpportunityStatus, notified: boolean): ExchangeDecision => ({ status: 200, body: { ok: true, id, status, notified } });
  const conflict = (status: ExchangeOpportunityStatus): ExchangeDecision => ({
    status: 409,
    body: { error: `This opportunity is already ${status.replace(/_/g, " ")}.` },
  });

  if (decision === "approved") {
    if (opportunity.status === "open") return done("open", false); // already approved (or never gated): a repeat
    if (opportunity.status !== "awaiting_approval") return conflict(opportunity.status);
    // The status, the writer's notice and the history entry are saved together, so the writer is never left
    // untold: if any part fails, nothing is saved and NexBoard's retry starts again from awaiting_approval.
    const claimed = await prisma.$transaction(async (tx) => {
      const claim = await tx.exchangeOpportunity.updateMany({
        where: { id, status: "awaiting_approval" },
        data: { status: "open", nexboardDecidedAt: now },
      });
      if (claim.count !== 1) return false;
      await tx.notification.create({
        data: {
          userId: opportunity.authorId,
          type: "exchange_approved",
          text: `MYHitch approved your Exchange Hub submission for "${title}". It's now with the Lens editors.`,
        },
      });
      await tx.exchangeOpportunityEvent.create({
        data: { opportunityId: id, actorId: null, action: "nexboard_approved", note: `${NOTE_PREFIX} approved the submission.` },
      });
      return true;
    });
    if (!claimed) return decideOpportunity(id, decision, reasons); // changed under us: answer for its new status
    // The editors' notice comes after the decision is saved; if it fails the decision still stands and is reported.
    try {
      await notifyEditorsOfSubmission(title);
    } catch (err) {
      console.error("[nexboard exchange] editors not notified of approved submission", id, err);
    }
    refresh();
    return done("open", true);
  }

  // rejected
  if (opportunity.status === "rejected") return done("rejected", false);
  if (opportunity.status !== "awaiting_approval" && opportunity.status !== "open") return conflict(opportunity.status);
  const reasonText = reasons.join("; ");
  const claimed = await prisma.$transaction(async (tx) => {
    const claim = await tx.exchangeOpportunity.updateMany({
      where: { id, status: opportunity.status },
      data: { status: "rejected", resolvedAt: now, nexboardDecidedAt: now },
    });
    if (claim.count !== 1) return false;
    // Back to "approved": it passed review before it went in (EXCHANGE_ELIGIBLE_STATUSES), so it can be published normally.
    await tx.article.updateMany({
      where: { id: opportunity.articleId, status: "pending_exchange" },
      data: { status: "approved", destination: "main_app" },
    });
    await tx.notification.create({
      data: {
        userId: opportunity.authorId,
        type: "exchange_rejected",
        text: `MYHitch did not approve your Exchange Hub submission for "${title}": ${reasonText}. The article is still approved: you can publish it on Lens from Submit Article.`,
      },
    });
    await tx.exchangeOpportunityEvent.create({
      data: { opportunityId: id, actorId: null, action: "nexboard_rejected", note: `${NOTE_PREFIX}: ${reasonText}` },
    });
    return true;
  });
  if (!claimed) return decideOpportunity(id, decision, reasons);
  refresh();
  return done("rejected", true);
}
