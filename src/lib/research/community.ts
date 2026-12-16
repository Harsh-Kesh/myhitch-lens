import "server-only";

import type { Prisma } from "@/generated/prisma/client";

import { findMembership } from "@/lib/institutions";
import { institutionOpen } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import { syncContributorRank } from "@/lib/ranking";
import { emailLookups, paperFor, type R } from "@/lib/research/papers";

/**
 * Learning and community in the Research Studio: peer review circles (reviews earn Contributor Score points),
 * webinars, workshops and challenges, and staff mentors. Circles, mentors and institution events stay inside one
 * Lens Academic institution.
 */

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Points a reviewer earns: for a complete review, and more when the author marks it helpful. */
export const REVIEW_POINTS = 5;
export const HELPFUL_POINTS = 10;

async function activeMembership(userId: string) {
  const m = await findMembership(userId);
  return m && institutionOpen(m.institution.status) ? m : null;
}

async function notify(userId: string, text: string) {
  await prisma.notification.create({ data: { userId, type: "system", text: text.slice(0, 500) } });
}

// ---------------------------------------------------------------------------
// Review circles
// ---------------------------------------------------------------------------

export interface CircleView {
  id: string;
  name: string;
  members: { userId: string; name: string }[];
  papers: { id: string; title: string; ownerName: string; ownerId: string; reviewed: boolean; reviews: number }[];
  createdAt: string;
}

export async function myCircles(userId: string): Promise<CircleView[]> {
  const rows = await prisma.reviewCircle.findMany({
    where: { members: { some: { userId } } },
    orderBy: { createdAt: "desc" },
    include: {
      members: { include: { user: { select: { displayName: true } } }, orderBy: { createdAt: "asc" } },
      papers: { select: { id: true, title: true, ownerId: true, owner: { select: { displayName: true } }, peerReviews: { select: { reviewerId: true } } } },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    members: c.members.map((m) => ({ userId: m.userId, name: m.user.displayName })),
    papers: c.papers.map((p) => ({ id: p.id, title: p.title || "Untitled paper", ownerName: p.owner.displayName, ownerId: p.ownerId, reviewed: p.peerReviews.some((r) => r.reviewerId === userId), reviews: p.peerReviews.length })),
    createdAt: c.createdAt.toISOString(),
  }));
}

export async function createCircle(userId: string, name: unknown): Promise<R<{ id: string }>> {
  const m = await activeMembership(userId);
  if (!m) return fail("Review circles are for members of a Lens Academic institution.");
  const n = typeof name === "string" ? name.trim().slice(0, 80) : "";
  if (n.length < 3) return fail("Give the circle a name.");
  const mine = await prisma.reviewCircleMember.count({ where: { userId } });
  if (mine >= 20) return fail("You're in 20 circles already.");
  const c = await prisma.reviewCircle.create({ data: { institutionId: m.institution.id, name: n, createdById: userId, members: { create: { userId } } }, select: { id: true } });
  return { ok: true, id: c.id };
}

/** Any circle member adds another member of the same institution, by email. */
export async function addCircleMember(userId: string, circleId: unknown, email: unknown): Promise<R<{ name: string }>> {
  const circle = await prisma.reviewCircle.findFirst({ where: { id: String(circleId), members: { some: { userId } } }, select: { id: true, name: true, institutionId: true, _count: { select: { members: true } } } });
  if (!circle) return fail("Circle not found.");
  if (circle._count.members >= 12) return fail("A circle can have up to 12 members; start another one.");
  const e = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
  if (!e) return fail("Enter their email address.");
  // Same answer whether the email has no account or belongs to someone elsewhere, and only a few misses an hour.
  if (emailLookups.retryAfter(userId) > 0) return fail("Too many emails that couldn't be added. Try again in a little while.");
  const user = await prisma.user.findUnique({ where: { email: e }, select: { id: true, displayName: true } });
  const m = user ? await findMembership(user.id) : null;
  if (!user || !m || m.institution.id !== circle.institutionId) {
    emailLookups.fail(userId);
    return fail("Add someone from your own institution on Lens Academic, by the email they sign in with.");
  }
  await prisma.reviewCircleMember.upsert({ where: { circleId_userId: { circleId: circle.id, userId: user.id } }, update: {}, create: { circleId: circle.id, userId: user.id } });
  await notify(user.id, `You were added to the peer review circle "${circle.name}" in the Research Studio.`);
  return { ok: true, name: user.displayName };
}

export async function leaveCircle(userId: string, circleId: unknown): Promise<R> {
  const id = String(circleId);
  await prisma.reviewCircleMember.deleteMany({ where: { circleId: id, userId } });
  // Papers this person shared leave the circle with them.
  await prisma.researchPaper.updateMany({ where: { circleId: id, ownerId: userId }, data: { circleId: null } });
  if ((await prisma.reviewCircleMember.count({ where: { circleId: id } })) === 0) await prisma.reviewCircle.deleteMany({ where: { id } });
  return { ok: true };
}

/** The author shares a paper with one of their circles for peer review (or stops sharing, with null). */
export async function sharePaperWithCircle(userId: string, paperId: string, circleId: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "publish");
  if (!access.ok) return access;
  if (circleId === null || circleId === "") {
    await prisma.researchPaper.update({ where: { id: paperId }, data: { circleId: null } });
    return { ok: true };
  }
  const circle = await prisma.reviewCircle.findFirst({ where: { id: String(circleId), members: { some: { userId } } }, select: { id: true, name: true, members: { select: { userId: true } } } });
  if (!circle) return fail("Circle not found.");
  await prisma.researchPaper.update({ where: { id: paperId }, data: { circleId: circle.id } });
  await prisma.notification.createMany({
    data: circle.members.filter((m) => m.userId !== userId).map((m) => ({ userId: m.userId, type: "system", text: `"${access.paper.title || "A paper"}" was shared with your circle "${circle.name}" for peer review.` })),
  });
  return { ok: true };
}

export const REVIEW_CRITERIA = ["clarity", "method", "evidence", "writing"] as const;

export async function submitPeerReview(userId: string, paperId: string, input: { scores: unknown; strengths: unknown; improvements: unknown }): Promise<R> {
  const access = await paperFor(userId, paperId, "peer_review");
  if (!access.ok) return access;
  const raw = (input.scores ?? {}) as Record<string, unknown>;
  const scores: Record<string, number> = {};
  for (const c of REVIEW_CRITERIA) {
    const n = Number(raw[c]);
    if (!Number.isInteger(n) || n < 1 || n > 5) return fail("Score each criterion from 1 to 5.");
    scores[c] = n;
  }
  const strengths = typeof input.strengths === "string" ? input.strengths.trim().slice(0, 4000) : "";
  const improvements = typeof input.improvements === "string" ? input.improvements.trim().slice(0, 4000) : "";
  if (strengths.length < 30 || improvements.length < 30) return fail("Write at least a couple of sentences on strengths and on what to improve.");
  const existing = await prisma.peerReview.findUnique({ where: { paperId_reviewerId: { paperId, reviewerId: userId } }, select: { id: true, pointsAwarded: true } });
  const paper = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { circleId: true } });
  const data = { scores: scores as Prisma.InputJsonValue, strengths, improvements };
  if (existing) await prisma.peerReview.update({ where: { id: existing.id }, data });
  else await prisma.peerReview.create({ data: { ...data, paperId, reviewerId: userId, circleId: paper?.circleId ?? null, pointsAwarded: REVIEW_POINTS } });
  if (!existing) {
    await syncContributorRank(userId);
    await notify(access.paper.ownerId, `You have a new peer review on "${access.paper.title || "your paper"}".`);
  }
  return { ok: true };
}

/** The author rates a review; the first "helpful" adds the bonus points to the reviewer's Contributor Score. */
export async function rateReview(userId: string, paperId: string, reviewId: unknown, helpful: unknown): Promise<R> {
  const access = await paperFor(userId, paperId, "publish");
  if (!access.ok) return access;
  const review = await prisma.peerReview.findFirst({ where: { id: String(reviewId), paperId }, select: { id: true, reviewerId: true, pointsAwarded: true } });
  if (!review) return fail("Review not found.");
  const isHelpful = helpful === true;
  const points = isHelpful ? REVIEW_POINTS + HELPFUL_POINTS : REVIEW_POINTS;
  await prisma.peerReview.update({ where: { id: review.id }, data: { helpful: isHelpful, pointsAwarded: points } });
  if (points !== review.pointsAwarded) await syncContributorRank(review.reviewerId);
  if (isHelpful && review.pointsAwarded < points) await notify(review.reviewerId, `Your peer review was marked helpful: +${HELPFUL_POINTS} Contributor Score points.`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Events: webinars, workshops, challenges
// ---------------------------------------------------------------------------

export const EVENT_KINDS = ["webinar", "workshop", "challenge"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface EventView {
  id: string;
  kind: EventKind;
  title: string;
  description: string;
  url: string | null;
  startsAt: string | null;
  endsAt: string | null;
  scope: string;
  entries: number;
  myEntry: { paperId: string | null; paperTitle: string | null } | null;
}

export async function eventsFor(userId: string, opts: { includePast?: boolean } = {}): Promise<EventView[]> {
  const m = await findMembership(userId);
  const since = new Date(Date.now() - 24 * 3600_000);
  const rows = await prisma.studentEvent.findMany({
    where: {
      AND: [
        { OR: [{ institutionId: null }, ...(m ? [{ institutionId: m.institution.id }] : [])] },
        ...(opts.includePast ? [] : [{ OR: [{ endsAt: { gte: since } }, { endsAt: null, startsAt: { gte: since } }, { endsAt: null, startsAt: null }] }]),
      ],
    },
    orderBy: [{ startsAt: "asc" }, { createdAt: "desc" }],
    take: 100,
    include: {
      institution: { select: { name: true } },
      _count: { select: { entries: true } },
      entries: { where: { userId }, select: { paperId: true, paper: { select: { title: true } } } },
    },
  });
  return rows.map((e) => ({
    id: e.id,
    kind: (EVENT_KINDS as readonly string[]).includes(e.kind) ? (e.kind as EventKind) : "webinar",
    title: e.title,
    description: e.description,
    url: e.url,
    startsAt: e.startsAt?.toISOString() ?? null,
    endsAt: e.endsAt?.toISOString() ?? null,
    scope: e.institution?.name ?? "All Lens Academic",
    entries: e._count.entries,
    myEntry: e.entries[0] ? { paperId: e.entries[0].paperId, paperTitle: e.entries[0].paper?.title ?? null } : null,
  }));
}

function parseDate(v: unknown): Date | null | "bad" {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "bad" : d;
}

/**
 * An institution's owner, admin or editor adds an event for its members; a MYHitch admin (User.role admin) adds one
 * for all of Lens Academic.
 */
export async function createEvent(userId: string, input: { kind: unknown; title: unknown; description: unknown; url: unknown; startsAt: unknown; endsAt: unknown; global?: unknown }): Promise<R<{ id: string }>> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  let institutionId: string | null = null;
  if (input.global === true) {
    if (user?.role !== "admin") return fail("Only MYHitch admins add events for everyone.");
  } else {
    const m = await activeMembership(userId);
    if (!m || (m.role !== "owner" && m.role !== "admin" && m.role !== "editor")) return fail("Your institution's owner, admins and editors add events.");
    institutionId = m.institution.id;
  }
  if (!(EVENT_KINDS as readonly string[]).includes(input.kind as string)) return fail("Choose webinar, workshop or challenge.");
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 140) : "";
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 4000) : "";
  if (title.length < 3 || description.length < 10) return fail("Add a title and a description.");
  const url = typeof input.url === "string" && input.url.trim() ? input.url.trim().slice(0, 500) : null;
  if (url && !/^https:\/\//i.test(url)) return fail("The link must start with https://.");
  const startsAt = parseDate(input.startsAt);
  const endsAt = parseDate(input.endsAt);
  if (startsAt === "bad" || endsAt === "bad") return fail("Enter valid dates.");
  if (input.kind === "challenge" && !endsAt) return fail("A challenge needs a closing date.");
  const e = await prisma.studentEvent.create({ data: { institutionId, kind: input.kind as string, title, description, url, startsAt, endsAt, createdById: userId }, select: { id: true } });
  return { ok: true, id: e.id };
}

export async function deleteEvent(userId: string, eventId: unknown): Promise<R> {
  const e = await prisma.studentEvent.findUnique({ where: { id: String(eventId) }, select: { id: true, institutionId: true, createdById: true } });
  if (!e) return fail("Event not found.");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const m = await findMembership(userId);
  const allowed = e.institutionId ? m?.institution.id === e.institutionId && (m.role === "owner" || m.role === "admin" || e.createdById === userId) : user?.role === "admin";
  if (!allowed) return fail("You can't remove this event.");
  await prisma.studentEvent.delete({ where: { id: e.id } });
  return { ok: true };
}

/** Enter a challenge with one of your papers (or withdraw with null). */
export async function enterChallenge(userId: string, eventId: unknown, paperId: unknown): Promise<R> {
  const events = await eventsFor(userId, { includePast: true });
  const ev = events.find((x) => x.id === eventId);
  if (!ev || ev.kind !== "challenge") return fail("Challenge not found.");
  if (ev.endsAt && new Date(ev.endsAt).getTime() < Date.now()) return fail("This challenge has closed.");
  if (paperId === null) {
    await prisma.studentEventEntry.deleteMany({ where: { eventId: ev.id, userId } });
    return { ok: true };
  }
  const paper = await prisma.researchPaper.findFirst({ where: { id: String(paperId), ownerId: userId }, select: { id: true } });
  if (!paper) return fail("Choose one of your own papers.");
  await prisma.studentEventEntry.upsert({ where: { eventId_userId: { eventId: ev.id, userId } }, update: { paperId: paper.id }, create: { eventId: ev.id, userId, paperId: paper.id } });
  return { ok: true };
}

/** Entries to a challenge, for its institution's staff (or MYHitch admins for global ones). */
export async function challengeEntries(userId: string, eventId: string): Promise<{ name: string; paperTitle: string | null; enteredAt: string }[] | null> {
  const e = await prisma.studentEvent.findUnique({ where: { id: eventId }, select: { institutionId: true } });
  if (!e) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const m = await findMembership(userId);
  const staff = e.institutionId ? m?.institution.id === e.institutionId && m.role !== "student" : user?.role === "admin";
  if (!staff) return null;
  const rows = await prisma.studentEventEntry.findMany({ where: { eventId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, user: { select: { displayName: true } }, paper: { select: { title: true } } } });
  return rows.map((r) => ({ name: r.user.displayName, paperTitle: r.paper?.title ?? null, enteredAt: r.createdAt.toISOString() }));
}

// ---------------------------------------------------------------------------
// Mentors
// ---------------------------------------------------------------------------

export async function listMentors(userId: string): Promise<{ userId: string; name: string; topics: string[]; department: string | null }[]> {
  const m = await activeMembership(userId);
  if (!m) return [];
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId: m.institution.id, mentor: true, removedAt: null, role: { not: "student" }, userId: { not: userId } },
    select: { userId: true, mentorTopics: true, user: { select: { displayName: true } }, department: { select: { name: true } } },
    orderBy: { user: { displayName: "asc" } },
    take: 200,
  });
  return rows.map((r) => ({ userId: r.userId, name: r.user.displayName, topics: r.mentorTopics, department: r.department?.name ?? null }));
}

/** Staff offer (or stop offering) to mentor students, with the topics they can help with. */
export async function setMentorOffer(userId: string, input: { mentor: unknown; topics: unknown }): Promise<R> {
  const m = await activeMembership(userId);
  if (!m || m.role === "student") return fail("Staff of a Lens Academic institution can offer mentoring.");
  const topics = Array.isArray(input.topics) ? [...new Set(input.topics.filter((t): t is string => typeof t === "string").map((t) => t.trim().slice(0, 50)).filter(Boolean))].slice(0, 10) : [];
  await prisma.institutionMember.update({ where: { id: m.memberId }, data: { mentor: input.mentor === true, mentorTopics: topics } });
  return { ok: true };
}

export async function myMentorOffer(userId: string): Promise<{ canOffer: boolean; mentor: boolean; topics: string[] }> {
  const m = await activeMembership(userId);
  if (!m || m.role === "student") return { canOffer: false, mentor: false, topics: [] };
  const row = await prisma.institutionMember.findUnique({ where: { id: m.memberId }, select: { mentor: true, mentorTopics: true } });
  return { canOffer: true, mentor: row?.mentor ?? false, topics: row?.mentorTopics ?? [] };
}

export async function requestMentor(userId: string, mentorId: unknown, message: unknown): Promise<R> {
  const m = await activeMembership(userId);
  if (!m) return fail("Mentoring is for members of a Lens Academic institution.");
  const mentors = await listMentors(userId);
  const mentor = mentors.find((x) => x.userId === mentorId);
  if (!mentor) return fail("That mentor isn't available.");
  const text = typeof message === "string" ? message.trim().slice(0, 2000) : "";
  if (text.length < 20) return fail("Tell them briefly what you'd like help with.");
  const open = await prisma.mentorRequest.count({ where: { fromUserId: userId, status: "open" } });
  if (open >= 5) return fail("You have 5 open requests; wait for answers first.");
  await prisma.mentorRequest.create({ data: { institutionId: m.institution.id, fromUserId: userId, toUserId: mentor.userId, message: text } });
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  await notify(mentor.userId, `${me?.displayName ?? "A student"} asked you for mentoring in the Research Studio.`);
  return { ok: true };
}

export async function answerMentorRequest(userId: string, requestId: unknown, accept: unknown): Promise<R> {
  const req = await prisma.mentorRequest.findFirst({ where: { id: String(requestId), toUserId: userId, status: "open" }, select: { id: true, fromUserId: true } });
  if (!req) return fail("Request not found.");
  await prisma.mentorRequest.update({ where: { id: req.id }, data: { status: accept === true ? "accepted" : "declined", answeredAt: new Date() } });
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  await notify(req.fromUserId, accept === true ? `${me?.displayName ?? "Your mentor"} accepted your mentoring request. Their email is on the Mentors page.` : `${me?.displayName ?? "The mentor"} can't take your mentoring request right now.`);
  return { ok: true };
}

export async function mentorRequests(userId: string) {
  const [sent, received] = await Promise.all([
    prisma.mentorRequest.findMany({ where: { fromUserId: userId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, message: true, status: true, createdAt: true, toUser: { select: { displayName: true, email: true } } } }),
    prisma.mentorRequest.findMany({ where: { toUserId: userId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, message: true, status: true, createdAt: true, fromUser: { select: { displayName: true, email: true } } } }),
  ]);
  return {
    // The mentor's email is shown to the student only once they accept.
    sent: sent.map((r) => ({ id: r.id, message: r.message, status: r.status, createdAt: r.createdAt.toISOString(), name: r.toUser.displayName, email: r.status === "accepted" ? r.toUser.email : null })),
    received: received.map((r) => ({ id: r.id, message: r.message, status: r.status, createdAt: r.createdAt.toISOString(), name: r.fromUser.displayName, email: r.status === "accepted" ? r.fromUser.email : null })),
  };
}
