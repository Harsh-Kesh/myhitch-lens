import "server-only";

import { revalidatePath } from "next/cache";

import { decideAdBooking } from "@/lib/adBookings";
import { AD_HOLD_DAYS } from "@/lib/adCatalog";
import { formatAud } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { approveAdBooking, articleAwaitsPayment } from "@/lib/publicationOrders";
import { announcePublished, isFutureSchedule } from "@/lib/scheduledPublishing";
import { recordStaffAction, type StaffActor } from "@/lib/staffAudit";

/**
 * What a MYHitch decision does to a submitted article or a booked advertisement. Lens's own editor screens and MYHitch
 * NexBoard (lib/nexboardPublishing.ts) both decide through here, so the rules, the notices and the audit log are the same.
 */

/**
 * With NEXBOARD_PUBLISHING_GATE on, submitted articles and advertisements are decided only in MYHitch NexBoard
 * (NexBoard plan 13zz74); Lens's editor screens show them but no longer decide.
 */
export function publishingGateOn(): boolean {
  return process.env.NEXBOARD_PUBLISHING_GATE === "on";
}

export const DECIDED_IN_NEXBOARD = "MYHitch decides this in NexBoard.";

export type Decision = "approve" | "request_changes" | "reject";
export type Outcome<S extends string> = { ok: true; status: S } | { error: string; missing?: true };

/** Only articles waiting in the editorial queue can be decided (see listReviewQueue). */
const REVIEWABLE = "in_review" as const;
const NOT_WAITING = "This article isn't waiting for review any more: someone may already have decided it. Refresh the queue.";
const MAX_NOTE = 4000;

function refresh(...paths: string[]) {
  for (const p of paths) revalidatePath(p);
}

/** Approves a submission: published (now, or at [publishAt]), or, in a paid package, waiting for its author to pay. */
export async function approveSubmission(articleId: string, by: StaffActor, publishAt?: Date): Promise<Outcome<"published" | "scheduled" | "approved">> {
  const existing = await prisma.article.findUnique({ where: { id: articleId }, select: { destination: true, title: true, authorId: true, publishFeeCents: true } });
  if (!existing) return { error: "Article not found.", missing: true };
  if (existing.destination === "exchange_hub") {
    return { error: "This article is destined for the Exchange Hub: resolve it from there instead of publishing directly." };
  }

  const when = publishAt ?? new Date();
  if (Number.isNaN(when.getTime())) return { error: "That publication date isn't valid." };
  // A future date schedules it: not public and nobody notified until then (lib/scheduledPublishing.ts releases it).
  const later = isFutureSchedule(when);

  // Pay per publication: an article in a paid package is approved but waits for its author to pay; paying publishes it
  // (on the chosen date, if there is one). Nothing is public and nobody is told until then.
  if (await articleAwaitsPayment({ id: articleId, publishFeeCents: existing.publishFeeCents })) {
    const held = await prisma.article.updateMany({
      where: { id: articleId, status: REVIEWABLE },
      data: { status: "approved", verified: true, scheduledAt: later ? when : null, publishedAt: null },
    });
    if (held.count === 0) return { error: NOT_WAITING };
    await prisma.notification.create({
      data: {
        userId: existing.authorId,
        type: "publish",
        text: `Your article "${existing.title}" was approved. Pay ${formatAud(existing.publishFeeCents ?? 0)} in Submit Article to publish it${later ? ` on ${when.toLocaleDateString("en-AU")}` : ""}.`,
      },
    });
    await recordStaffAction(by, "article.approve_awaiting_payment", { type: "article", id: articleId }, existing.title);
    refresh("/editorial", "/submit-article");
    return { ok: true, status: "approved" };
  }

  // Claim the article: only one that is still in review can be published, so a rejected, taken-down or draft
  // article can't be published by id, and two editors (or a double click) can't publish and notify twice.
  const claimed = await prisma.article.updateMany({
    where: { id: articleId, status: REVIEWABLE },
    data: later
      ? { status: "scheduled", verified: true, scheduledAt: when, publishedAt: null }
      : { status: "published", verified: true, publishedAt: new Date(), scheduledAt: null },
  });
  if (claimed.count === 0) return { error: NOT_WAITING };

  if (!later) await announcePublished(articleId);
  await recordStaffAction(by, later ? "article.schedule" : "article.publish", { type: "article", id: articleId }, later ? `${existing.title} · for ${when.toISOString()}` : existing.title);
  refresh("/editorial", "/explore");
  return { ok: true, status: later ? "scheduled" : "published" };
}

/** The note an author reads on a returned submission: signed with the decider's own name, never one sent by the browser. */
export const revisionNote = (by: StaffActor, text: string) => `[${by.role === "nexboard" ? "MYHitch review" : by.name}] ${text}`;

/** Sends a submission back with notes, or rejects it with a reason; the author sees the text either way. */
export async function returnSubmission(articleId: string, by: StaffActor, decision: "request_changes" | "reject", raw: string): Promise<Outcome<"changes_requested" | "rejected">> {
  const text = raw.trim().slice(0, MAX_NOTE);
  if (!text) return { error: decision === "reject" ? "Write a reason first." : "Write the revision notes first." };
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { title: true, authorId: true } });
  if (!article) return { error: "Article not found.", missing: true };

  const reject = decision === "reject";
  const status = reject ? "rejected" : "changes_requested";
  const short = `${text.slice(0, 120)}${text.length > 120 ? "…" : ""}`;
  const done = await prisma.$transaction(async (tx) => {
    // Only an article in review: this must never quietly unpublish a live one.
    const claimed = await tx.article.updateMany({ where: { id: articleId, status: REVIEWABLE }, data: { status } });
    if (claimed.count === 0) return false;
    await tx.revision.create({ data: { articleId, editorId: by.id, note: reject ? text : revisionNote(by, text) } });
    await tx.notification.create({
      data: reject
        ? { userId: article.authorId, type: "rejected", text: `Your article "${article.title}" was rejected: ${short} You can appeal this decision from your dashboard.` }
        : { userId: article.authorId, type: "revision", text: `Your article "${article.title}" requires revisions: ${short}` },
    });
    return true;
  });
  if (!done) return { error: NOT_WAITING };
  await recordStaffAction(by, reject ? "article.reject" : "article.request_changes", { type: "article", id: articleId }, `${article.title} · ${text}`);
  refresh("/editorial", "/author-dashboard");
  return { ok: true, status };
}

/** Decides an advertisement: approving holds its space while the advertiser pays; otherwise [note] goes to the advertiser. */
export async function decideAdvertisement(bookingId: string, by: StaffActor, decision: Decision, note = ""): Promise<Outcome<"approved" | "changes_requested" | "rejected">> {
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { userId: true, brand: true } });
  if (!b) return { error: "Booking not found.", missing: true };
  const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "changes_requested";
  const r = status === "approved" ? await approveAdBooking(bookingId, by.id) : await decideAdBooking(bookingId, by.id, status, note);
  if ("error" in r) return { error: r.error };
  const text = {
    approved: `Your ad for ${b.brand} was approved. Pay within ${AD_HOLD_DAYS} days in Advertise to keep the space.`,
    rejected: `Your ad for ${b.brand} wasn't approved. See the note in Advertise.`,
    changes_requested: `MYHitch asked for changes to your ad for ${b.brand}. See Advertise.`,
  }[status];
  await prisma.notification.create({ data: { userId: b.userId, type: "system", text } });
  const action = status === "approved" ? "ad.approve" : status === "rejected" ? "ad.reject" : "ad.request_changes";
  await recordStaffAction(by, action, { type: "ad_booking", id: bookingId }, status === "approved" ? b.brand : `${b.brand} · ${note}`);
  refresh("/editorial/ads", "/advertise");
  return { ok: true, status };
}
