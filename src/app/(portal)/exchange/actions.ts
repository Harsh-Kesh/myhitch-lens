"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { getEntitlements, upgradeMessage } from "@/lib/entitlements";
import { prisma } from "@/lib/prisma";
import { mintProvenance } from "@/lib/provenance";
import { feeFor, round2 } from "@/lib/marketplace";
import { feeRateForArticle } from "@/lib/businessTerms";
import {
  EXCHANGE_EDITOR_STATUSES,
  EXCHANGE_ELIGIBLE_STATUSES,
  EXCHANGE_OPEN_STATUSES,
  countActiveListings,
  exchangeGateOn,
  isCopyrightClear,
  notifyEditorsOfSubmission,
} from "@/lib/exchange";
import { isSuspended } from "@/lib/authGuards";
import { isEligibleToSubmit } from "@/lib/verification";
import { syncContributorRank } from "@/lib/ranking";
import { isValidAbnChecksum } from "@/lib/abn";
import { ABN_COUNTRY } from "@/lib/platformConfig";
import type { ExchangeOpportunityType } from "@/generated/prisma/client";

export type ActionResult = { error: string } | { ok: true };

async function requireAuthor() {
  const session = await auth();
  if (!session?.user || session.user.role !== "author") throw new Error("Not authorized");
  if (await isSuspended(session.user.id)) throw new Error("Your account is suspended.");
  return session.user;
}

async function requireEditor() {
  const session = await auth();
  if (!session?.user || !["editor", "admin"].includes(session.user.role)) {
    throw new Error("Not authorized");
  }
  return session.user;
}

async function logEvent(opportunityId: string, actorId: string | null, action: string, note?: string) {
  await prisma.exchangeOpportunityEvent.create({
    data: { opportunityId, actorId, action, note },
  });
}

/** Author routes an unpublished article to the Exchange Hub instead of publishing it directly. */
export async function submitToExchangeHub(input: {
  articleId: string;
  type: ExchangeOpportunityType;
  description: string;
  expectedValue?: number | null;
  closingAt?: string | null;
  brandPlacementNotes?: string;
  sponsorAckRequirements?: string;
  commercialConditions?: string;
}): Promise<ActionResult> {
  const user = await requireAuthor();

  const { eligible, missing } = await isEligibleToSubmit(user.id);
  if (!eligible) {
    return { error: `Get verified before submitting — complete your profile: ${missing.join(", ")}.` };
  }

  // Real sponsorship money changes hands here, so — for Australian authors —
  // a valid ABN must be on file, checked directly rather than only relying on
  // the general verification gate above (which is a broader, evolving rule).
  const profile = await prisma.profile.findUnique({ where: { userId: user.id }, select: { country: true, abn: true } });
  if (profile?.country === ABN_COUNTRY && !(profile.abn && isValidAbnChecksum(profile.abn))) {
    return { error: "Add a valid ABN to your profile before submitting to the Exchange Hub." };
  }

  const entitlements = await getEntitlements(user.id);
  if (!entitlements.sponsoredArticles) {
    return { error: upgradeMessage("Sponsored articles through the Exchange Hub aren't included in your plan.") };
  }
  if (entitlements.exchangeListings !== null && (await countActiveListings(user.id)) >= entitlements.exchangeListings) {
    const n = entitlements.exchangeListings;
    return {
      error: upgradeMessage(
        `Your plan includes ${n} Exchange Hub listing${n === 1 ? "" : "s"} at a time and you're using ${n === 1 ? "it" : "them all"}. Withdraw one or wait for it to finish.`,
      ),
    };
  }

  const description = input.description.trim();
  if (!description) return { error: "Describe the opportunity for reviewing businesses." };

  const article = await prisma.article.findUnique({
    where: { id: input.articleId },
    select: { authorId: true, status: true, title: true },
  });
  if (!article) return { error: "Article not found." };
  if (article.authorId !== user.id) return { error: "Not your article." };
  if (!EXCHANGE_ELIGIBLE_STATUSES.includes(article.status as (typeof EXCHANGE_ELIGIBLE_STATUSES)[number])) {
    return { error: "Only an article that has passed review (Approved, not yet published) can go to the Exchange Hub." };
  }
  if (!(await isCopyrightClear(input.articleId))) {
    return { error: "Only articles with confirmed original rights and no open copyright complaint can go to the Exchange Hub." };
  }

  const existingOpen = await prisma.exchangeOpportunity.findFirst({
    where: { articleId: input.articleId, status: { in: EXCHANGE_OPEN_STATUSES } },
  });
  if (existingOpen) return { error: "This article already has an open Exchange Hub submission." };

  // With NexBoard's gate on, the submission waits for MYHitch's approval before the editors see it (contract 13zz11).
  const gated = exchangeGateOn();
  const opportunity = await prisma.exchangeOpportunity.create({
    data: {
      status: gated ? "awaiting_approval" : "open",
      articleId: input.articleId,
      authorId: user.id,
      type: input.type,
      description,
      expectedValue: input.expectedValue != null ? round2(Number(input.expectedValue)) : null,
      closingAt: input.closingAt ? new Date(input.closingAt) : null,
      brandPlacementNotes: input.brandPlacementNotes?.trim() || null,
      sponsorAckRequirements: input.sponsorAckRequirements?.trim() || null,
      commercialConditions: input.commercialConditions?.trim() || null,
    },
  });

  await prisma.article.update({
    where: { id: input.articleId },
    data: { status: "pending_exchange", destination: "exchange_hub" },
  });
  if (!gated) await notifyEditorsOfSubmission(article.title);
  await logEvent(opportunity.id, user.id, "submitted", description);

  revalidatePath("/exchange");
  revalidatePath("/editorial");
  return { ok: true };
}

/**
 * Author withdraws a submission that hasn't been resolved yet. The article goes back to "approved" (it passed review
 * before it went in, see EXCHANGE_ELIGIBLE_STATUSES), so the author can publish it the normal way.
 */
export async function cancelExchangeSubmission(opportunityId: string): Promise<ActionResult> {
  const user = await requireAuthor();

  const opportunity = await prisma.exchangeOpportunity.findUnique({ where: { id: opportunityId } });
  if (!opportunity) return { error: "Opportunity not found." };
  if (opportunity.authorId !== user.id) return { error: "Not your submission." };

  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.exchangeOpportunity.updateMany({
      where: { id: opportunityId, status: { in: EXCHANGE_OPEN_STATUSES } },
      data: { status: "cancelled" },
    });
    if (claimed.count === 0) return false;
    await tx.article.updateMany({
      where: { id: opportunity.articleId, status: "pending_exchange" },
      data: { status: "approved", destination: "main_app" },
    });
    return true;
  });
  if (!done) return { error: "This submission is already resolved." };
  await logEvent(opportunityId, user.id, "cancelled");

  revalidatePath("/exchange");
  revalidatePath("/editorial");
  return { ok: true };
}

/**
 * Once a sponsorship is live, the author can still pull the article back to
 * the ordinary main-app feed — the deal already struck and the money already
 * paid both stand; this only changes where the article is routed going
 * forward. An article is always exactly one of exchange_hub / main_app,
 * never both — this is the one documented path back from exchange_hub.
 */
export async function revertToMainApp(opportunityId: string): Promise<ActionResult> {
  const user = await requireAuthor();

  const opportunity = await prisma.exchangeOpportunity.findUnique({ where: { id: opportunityId } });
  if (!opportunity) return { error: "Opportunity not found." };
  if (opportunity.authorId !== user.id) return { error: "Not your submission." };
  if (opportunity.status !== "published") return { error: "Only a published Exchange Hub agreement can be reverted." };

  const article = await prisma.article.findUnique({
    where: { id: opportunity.articleId },
    select: { destination: true, title: true },
  });
  if (article?.destination !== "exchange_hub") {
    return { error: "This article isn't currently routed through the Exchange Hub." };
  }

  await prisma.$transaction([
    prisma.article.update({ where: { id: opportunity.articleId }, data: { destination: "main_app" } }),
    prisma.notification.create({
      data: {
        userId: user.id,
        type: "exchange_reverted",
        text: `"${article.title}" is no longer marked as an Exchange Hub sponsorship — it now shows as a regular MYHitch Lens article.`,
      },
    }),
  ]);
  await logEvent(opportunityId, user.id, "reverted_to_main_app");

  revalidatePath("/exchange");
  revalidatePath("/explore");
  revalidatePath("/article");
  return { ok: true };
}

/**
 * Records the outcome of negotiation — stands in for what MYHitch Connect will
 * eventually report back once a real Exchange Hub exists. Moves the
 * opportunity to `agreement_pending`, awaiting the separate approval step.
 */
export async function recordExchangeAgreement(input: {
  opportunityId: string;
  agreedBrandName: string;
  agreedValue: number;
  agreedTerms?: string;
}): Promise<ActionResult> {
  const editor = await requireEditor();

  const brandName = input.agreedBrandName.trim();
  if (!brandName) return { error: "Brand/sponsor name is required." };
  const value = round2(Number(input.agreedValue));
  if (!Number.isFinite(value) || value <= 0) return { error: "Enter a valid agreed value." };

  const opportunity = await prisma.exchangeOpportunity.findUnique({ where: { id: input.opportunityId } });
  if (!opportunity) return { error: "Opportunity not found." };
  if (!EXCHANGE_EDITOR_STATUSES.includes(opportunity.status)) return { error: "This opportunity is already resolved." };

  await prisma.exchangeOpportunity.update({
    where: { id: input.opportunityId },
    data: {
      status: "agreement_pending",
      agreedBrandName: brandName,
      agreedValue: value,
      agreedTerms: input.agreedTerms?.trim() || null,
    },
  });
  await logEvent(input.opportunityId, editor.id, "agreement_recorded", `${brandName} — A$${value.toFixed(2)}`);

  revalidatePath("/editorial");
  return { ok: true };
}

/**
 * MYHitch Approval — applies the agreed sponsorship and publishes the article.
 * Credits the author's wallet the same way an ownership sale does (sponsorship
 * fee split), so the payout flow (Stripe Connect) works identically either way.
 */
export async function approveExchangeOpportunity(opportunityId: string): Promise<ActionResult> {
  const editor = await requireEditor();

  const opportunity = await prisma.exchangeOpportunity.findUnique({
    where: { id: opportunityId },
    include: { article: { select: { title: true, authorId: true } } },
  });
  if (!opportunity) return { error: "Opportunity not found." };
  if (opportunity.status !== "agreement_pending") {
    return { error: "Record the agreed terms before approving." };
  }
  if (opportunity.agreedValue == null || !opportunity.agreedBrandName) {
    return { error: "Missing agreed terms." };
  }
  // Two people: approving credits the author's wallet, so the person who recorded the agreed value can't also
  // approve it. The newest recording counts (an agreement can be re-recorded before approval).
  const recorded = await prisma.exchangeOpportunityEvent.findFirst({
    where: { opportunityId, action: "agreement_recorded" },
    orderBy: { createdAt: "desc" },
    select: { actorId: true },
  });
  if (!recorded?.actorId || recorded.actorId === editor.id) {
    return { error: "Another editor or an admin has to approve this: the person who recorded the agreed terms can't approve them too." };
  }

  const value = Number(opportunity.agreedValue);
  // the company's own fee when NexBoard set terms for it (businessTerms.ts), else the catalogue's
  const own = await feeRateForArticle(opportunity.articleId);
  const fee = feeFor("sponsorship", value, own?.rateBp ?? null);
  const net = round2(value - fee);

  // Guard the status transition inside the transaction itself (not just the
  // read above) — updateMany's `where` re-checks the current status at write
  // time, so two concurrent approve clicks can't both credit the wallet for
  // the same deal. Only the first to commit succeeds; the second sees the
  // already-updated status and gets a clean "already resolved" error.
  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.exchangeOpportunity.updateMany({
      where: { id: opportunityId, status: "agreement_pending" },
      data: { status: "published", resolvedById: editor.id, resolvedAt: new Date() },
    });
    if (claim.count !== 1) {
      return { error: "This opportunity was already resolved." } as const;
    }

    await tx.article.update({
      where: { id: opportunity.articleId },
      data: { status: "published", verified: true, publishedAt: new Date() },
    });
    await tx.wallet.upsert({
      where: { userId: opportunity.authorId },
      update: { balance: { increment: net } },
      create: { userId: opportunity.authorId, balance: net },
    });
    await tx.revenueLedger.create({
      data: {
        userId: opportunity.authorId,
        articleId: opportunity.articleId,
        type: "sponsorship",
        gross: value,
        feeApplied: fee,
        net,
        meta: { kind: "exchange_opportunity", opportunityId, brand: opportunity.agreedBrandName, ...(own ? { rateBp: own.rateBp, termsId: own.termsId } : {}) },
      },
    });
    await tx.notification.create({
      data: {
        userId: opportunity.authorId,
        type: "exchange_approved",
        text: `Your Exchange Hub agreement with ${opportunity.agreedBrandName} was approved — "${opportunity.article.title}" is now published (A$${net.toFixed(2)} added to your wallet).`,
      },
    });
    return { ok: true } as const;
  });

  if ("error" in result) return result;

  await mintProvenance(opportunity.articleId);
  await logEvent(opportunityId, editor.id, "approved_and_published");
  await syncContributorRank(opportunity.authorId);

  revalidatePath("/editorial");
  revalidatePath("/exchange");
  revalidatePath("/explore");
  revalidatePath("/author-dashboard");
  return { ok: true };
}

/**
 * Rejects the opportunity outright. The article goes back to "approved" (it passed review before it went in), so the
 * author can still publish it the normal way.
 */
export async function rejectExchangeOpportunity(opportunityId: string, note: string): Promise<ActionResult> {
  const editor = await requireEditor();
  const text = note.trim().slice(0, 2000);
  if (!text) return { error: "A reason is required." };

  const opportunity = await prisma.exchangeOpportunity.findUnique({
    where: { id: opportunityId },
    include: { article: { select: { title: true } } },
  });
  if (!opportunity) return { error: "Opportunity not found." };

  const done = await prisma.$transaction(async (tx) => {
    const claimed = await tx.exchangeOpportunity.updateMany({
      where: { id: opportunityId, status: { in: EXCHANGE_EDITOR_STATUSES } },
      data: { status: "rejected", resolvedById: editor.id, resolvedAt: new Date() },
    });
    if (claimed.count === 0) return false;
    await tx.article.updateMany({
      where: { id: opportunity.articleId, status: "pending_exchange" },
      data: { status: "approved", destination: "main_app" },
    });
    await tx.notification.create({
      data: {
        userId: opportunity.authorId,
        type: "exchange_rejected",
        text: `Your Exchange Hub submission for "${opportunity.article.title}" was rejected: ${text}. The article is still approved: you can publish it on Lens from Submit Article.`,
      },
    });
    return true;
  });
  if (!done) return { error: "This opportunity is already resolved." };
  await logEvent(opportunityId, editor.id, "rejected", text);

  revalidatePath("/editorial");
  revalidatePath("/exchange");
  revalidatePath("/author-dashboard");
  return { ok: true };
}
