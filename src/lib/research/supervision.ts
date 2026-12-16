import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { findMembership } from "@/lib/institutions";
import { institutionOpen } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import type { R } from "@/lib/research/papers";
import {
  chatOpen,
  cleanMessage,
  cleanResearchAreas,
  isLive,
  MAX_MESSAGES_PER_MINUTE,
  MAX_PENDING_REQUESTS,
  parseRequestInput,
} from "@/lib/research/supervisionRules";

/**
 * Supervision on the server (lib/research/supervisionRules.ts has the rules). A student of an open Lens Academic
 * institution finds its lecturers and asks one to supervise them, optionally on one of their papers. The lecturer
 * accepts (and becomes the paper's supervisor) or declines. Once accepted, the two chat live: the chat page polls
 * /api/research/supervision/[id]/messages. Every function re-checks who is asking.
 */

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

async function activeMembership(userId: string) {
  const m = await findMembership(userId);
  return m && institutionOpen(m.institution.status) ? m : null;
}

async function notify(userId: string, text: string) {
  await prisma.notification.create({ data: { userId, type: "system", text: text.slice(0, 500) } });
}

async function nameOf(userId: string): Promise<string> {
  return (await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "Someone";
}

const quote = (topic: string) => `"${topic.length > 80 ? `${topic.slice(0, 77)}...` : topic}"`;

// ---------------------------------------------------------------------------
// Lecturers and their supervisor profile
// ---------------------------------------------------------------------------

export interface LecturerCard {
  userId: string;
  name: string;
  department: string | null;
  researchAreas: string[];
  acceptingStudents: boolean;
  /** The student's own request to this lecturer that is waiting or running, if any. */
  request: { id: string; status: string } | null;
}

/** The lecturers of the caller's institution, for students choosing a supervisor. */
export async function listLecturers(userId: string): Promise<LecturerCard[]> {
  const m = await activeMembership(userId);
  if (!m) return [];
  const [rows, live] = await Promise.all([
    prisma.institutionMember.findMany({
      where: { institutionId: m.institution.id, role: "lecturer", removedAt: null, pendingApproval: false, userId: { not: userId } },
      select: { userId: true, acceptingStudents: true, researchAreas: true, user: { select: { displayName: true } }, department: { select: { name: true } } },
      orderBy: { user: { displayName: "asc" } },
      take: 300,
    }),
    prisma.supervisionRequest.findMany({ where: { studentId: userId, status: { in: ["pending", "accepted"] } }, select: { id: true, status: true, lecturerId: true } }),
  ]);
  return rows.map((r) => {
    const mine = live.find((x) => x.lecturerId === r.userId);
    return {
      userId: r.userId,
      name: r.user.displayName,
      department: r.department?.name ?? null,
      researchAreas: r.researchAreas,
      acceptingStudents: r.acceptingStudents,
      request: mine ? { id: mine.id, status: mine.status } : null,
    };
  });
}

export async function mySupervisorProfile(userId: string): Promise<{ isLecturer: boolean; acceptingStudents: boolean; researchAreas: string[] }> {
  const m = await activeMembership(userId);
  if (!m || m.role !== "lecturer") return { isLecturer: false, acceptingStudents: false, researchAreas: [] };
  const row = await prisma.institutionMember.findUnique({ where: { id: m.memberId }, select: { acceptingStudents: true, researchAreas: true } });
  return { isLecturer: true, acceptingStudents: row?.acceptingStudents ?? true, researchAreas: row?.researchAreas ?? [] };
}

/** A lecturer says whether they take new students, and on what. */
export async function setSupervisorProfile(userId: string, input: { acceptingStudents: unknown; researchAreas: unknown }): Promise<R> {
  const m = await activeMembership(userId);
  if (!m || m.role !== "lecturer") return fail("Only lecturers have a supervisor profile.");
  await prisma.institutionMember.update({
    where: { id: m.memberId },
    data: { acceptingStudents: input.acceptingStudents === true, researchAreas: cleanResearchAreas(input.researchAreas) },
  });
  return { ok: true };
}

/** The student's own papers started in their institution, to attach to a request. */
export async function papersForSupervision(userId: string): Promise<{ id: string; title: string }[]> {
  const m = await activeMembership(userId);
  if (!m) return [];
  const rows = await prisma.researchPaper.findMany({
    where: { ownerId: userId, institutionId: m.institution.id },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true },
    take: 100,
  });
  return rows.map((p) => ({ id: p.id, title: p.title || "Untitled paper" }));
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export async function requestSupervision(userId: string, input: { lecturerId: unknown; paperId: unknown; topic: unknown; message: unknown }): Promise<R<{ id: string }>> {
  const m = await activeMembership(userId);
  if (!m) return fail("Supervision is for students of a university on Lens Academic.");
  if (m.role !== "student") return fail("Only students can request a supervisor.");
  const parsed = parseRequestInput(input);
  if (!parsed.ok) return parsed;

  const lecturerId = typeof input.lecturerId === "string" ? input.lecturerId : "";
  const lecturer = await prisma.institutionMember.findFirst({
    where: { institutionId: m.institution.id, userId: lecturerId, role: "lecturer", removedAt: null, pendingApproval: false },
    select: { acceptingStudents: true },
  });
  if (!lecturer || lecturerId === userId) return fail("That lecturer isn't available.");
  if (!lecturer.acceptingStudents) return fail("This lecturer isn't taking new students right now.");

  let paperId: string | null = null;
  if (typeof input.paperId === "string" && input.paperId) {
    const paper = await prisma.researchPaper.findFirst({ where: { id: input.paperId, ownerId: userId }, select: { id: true, institutionId: true } });
    if (!paper) return fail("Choose one of your own papers, or none.");
    if (paper.institutionId !== m.institution.id) return fail("That paper wasn't started in your university's Research Studio.");
    paperId = paper.id;
  }

  const [already, pending] = await Promise.all([
    prisma.supervisionRequest.findFirst({ where: { studentId: userId, lecturerId, status: { in: ["pending", "accepted"] } }, select: { status: true } }),
    prisma.supervisionRequest.count({ where: { studentId: userId, status: "pending" } }),
  ]);
  if (already && isLive(already.status))
    return fail(already.status === "accepted" ? "This lecturer already supervises you. Use your chat with them." : "You've already asked this lecturer. Wait for their answer.");
  if (pending >= MAX_PENDING_REQUESTS) return fail(`You have ${MAX_PENDING_REQUESTS} requests waiting. Wait for an answer, or cancel one first.`);

  let row: { id: string };
  try {
    row = await prisma.supervisionRequest.create({
      data: { institutionId: m.institution.id, studentId: userId, lecturerId, paperId, topic: parsed.value.topic, message: parsed.value.message },
      select: { id: true },
    });
  } catch (e) {
    // A double click or a second tab: the partial unique index allows one live request per student and lecturer.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("You've already asked this lecturer. Wait for their answer.");
    throw e;
  }
  await notify(lecturerId, `${await nameOf(userId)} asked you to supervise their research ${quote(parsed.value.topic)}. Answer on the Supervising page of the Research Studio.`);
  return { ok: true, id: row.id };
}

/** The lecturer's answer. Accepting adds them as the supervisor of the request's paper and opens the chat. */
export async function answerSupervision(userId: string, requestId: unknown, accept: unknown, note: unknown): Promise<R> {
  const req = await prisma.supervisionRequest.findFirst({
    where: { id: String(requestId), lecturerId: userId, status: "pending" },
    select: { id: true, institutionId: true, studentId: true, paperId: true, topic: true },
  });
  if (!req) return fail("Request not found, or it was already answered.");
  const yes = accept === true;
  if (yes) {
    const m = await activeMembership(userId);
    if (!m || m.role !== "lecturer" || m.institution.id !== req.institutionId) return fail("Only a lecturer of this university can accept.");
    const active = await activeMembers(req.institutionId, [req.studentId]);
    if (!active.has(req.studentId)) return fail("This student is no longer a member of your university.");
  }
  const answerNote = !yes && typeof note === "string" ? note.trim().slice(0, 500) || null : null;
  const now = new Date();
  // Claim it: a double click (or two tabs) can only answer once.
  const claimed = await prisma.supervisionRequest.updateMany({
    where: { id: req.id, status: "pending" },
    data: { status: yes ? "accepted" : "declined", answeredAt: now, answerNote, ...(yes ? { lecturerReadAt: now } : {}) },
  });
  if (claimed.count === 0) return fail("Request not found, or it was already answered.");
  if (yes && req.paperId) {
    await prisma.paperMember.upsert({
      where: { paperId_userId: { paperId: req.paperId, userId } },
      update: { role: "supervisor" },
      create: { paperId: req.paperId, userId, role: "supervisor", invitedById: req.studentId },
    });
  }
  const name = await nameOf(userId);
  await notify(
    req.studentId,
    yes
      ? `${name} accepted your supervision request ${quote(req.topic)}. Open your chat with them from Supervisors in the Research Studio.`
      : `${name} can't supervise ${quote(req.topic)} right now.${answerNote ? ` Their note: ${answerNote}` : ""}`,
  );
  return { ok: true };
}

/** The student withdraws a request the lecturer hasn't answered yet. */
export async function cancelSupervision(userId: string, requestId: unknown): Promise<R> {
  const req = await prisma.supervisionRequest.findFirst({ where: { id: String(requestId), studentId: userId, status: "pending" }, select: { id: true, lecturerId: true, topic: true } });
  if (!req) return fail("Request not found, or it was already answered.");
  const res = await prisma.supervisionRequest.updateMany({ where: { id: req.id, status: "pending" }, data: { status: "cancelled" } });
  if (!res.count) return fail("Request not found, or it was already answered.");
  // The lecturer was told about the request, so they are told it was withdrawn too.
  await notify(req.lecturerId, `${await nameOf(userId)} withdrew their supervision request ${quote(req.topic)}.`);
  return { ok: true };
}

/**
 * Either side ends a running supervision; the chat stays readable. The lecturer also stops supervising the paper the
 * request was about (their supervisor place on it goes), so they can no longer review, approve or edit it.
 */
export async function endSupervision(userId: string, requestId: unknown): Promise<R> {
  const req = await prisma.supervisionRequest.findFirst({
    where: { id: String(requestId), status: "accepted", OR: [{ studentId: userId }, { lecturerId: userId }] },
    select: { id: true, studentId: true, lecturerId: true, topic: true, paperId: true },
  });
  if (!req) return fail("This supervision isn't running.");
  const ended = await prisma.$transaction(async (tx) => {
    const claimed = await tx.supervisionRequest.updateMany({ where: { id: req.id, status: "accepted" }, data: { status: "ended", endedAt: new Date() } });
    if (claimed.count === 0) return false;
    if (req.paperId) {
      await tx.paperMember.deleteMany({ where: { paperId: req.paperId, userId: req.lecturerId, role: { in: ["supervisor", "co_supervisor"] } } });
    }
    return true;
  });
  if (!ended) return fail("This supervision isn't running.");
  const other = req.studentId === userId ? req.lecturerId : req.studentId;
  await notify(other, `${await nameOf(userId)} ended the supervision ${quote(req.topic)}. Your chat stays readable in the Research Studio.`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export interface SupervisionItem {
  id: string;
  status: string;
  topic: string;
  message: string;
  answerNote: string | null;
  createdAt: string;
  answeredAt: string | null;
  lastMessageAt: string | null;
  /** The other person: the lecturer for the student, the student for the lecturer. */
  otherName: string;
  paper: { id: string; title: string } | null;
  unread: number;
}

const ITEM_SELECT = {
  id: true,
  institutionId: true,
  status: true,
  topic: true,
  message: true,
  answerNote: true,
  createdAt: true,
  answeredAt: true,
  lastMessageAt: true,
  studentId: true,
  lecturerId: true,
  studentReadAt: true,
  lecturerReadAt: true,
  student: { select: { displayName: true } },
  lecturer: { select: { displayName: true } },
  paper: { select: { id: true, title: true } },
} as const;

type ItemRow = {
  id: string;
  institutionId: string;
  status: string;
  topic: string;
  message: string;
  answerNote: string | null;
  createdAt: Date;
  answeredAt: Date | null;
  lastMessageAt: Date | null;
  studentId: string;
  lecturerId: string;
  studentReadAt: Date | null;
  lecturerReadAt: Date | null;
  student: { displayName: string };
  lecturer: { displayName: string };
  paper: { id: string; title: string } | null;
};

async function toItem(userId: string, r: ItemRow): Promise<SupervisionItem> {
  const asStudent = r.studentId === userId;
  const readAt = asStudent ? r.studentReadAt : r.lecturerReadAt;
  const unread =
    r.lastMessageAt && (!readAt || r.lastMessageAt > readAt)
      ? await prisma.supervisionMessage.count({ where: { requestId: r.id, authorId: { not: userId }, ...(readAt ? { createdAt: { gt: readAt } } : {}) } })
      : 0;
  return {
    id: r.id,
    status: r.status,
    topic: r.topic,
    message: r.message,
    answerNote: r.answerNote,
    createdAt: r.createdAt.toISOString(),
    answeredAt: r.answeredAt?.toISOString() ?? null,
    lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
    otherName: asStudent ? r.lecturer.displayName : r.student.displayName,
    paper: r.paper ? { id: r.paper.id, title: r.paper.title || "Untitled paper" } : null,
    unread,
  };
}

/** The caller's supervisions, as a student and as a lecturer, newest activity first. */
export async function mySupervisions(userId: string): Promise<{ asStudent: SupervisionItem[]; asLecturer: SupervisionItem[] }> {
  const rows = await prisma.supervisionRequest.findMany({
    where: { OR: [{ studentId: userId }, { lecturerId: userId }] },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: ITEM_SELECT,
  });
  const items = await Promise.all(rows.map(async (r) => ({ student: r.studentId === userId, item: await toItem(userId, r) })));
  return { asStudent: items.filter((i) => i.student).map((i) => i.item), asLecturer: items.filter((i) => !i.student).map((i) => i.item) };
}

/**
 * Unread chat messages for the Studio menu's badges: as a student (the Supervisors link) and as a lecturer (the
 * Supervising link). One query, so it is cheap enough to run on every Studio page.
 */
export async function unreadSupervisionCounts(userId: string): Promise<{ asStudent: number; asLecturer: number }> {
  const rows = await prisma.$queryRaw<{ asStudent: number; asLecturer: number }[]>`
    select
      count(*) filter (where r."studentId" = ${userId} and (r."studentReadAt" is null or m."createdAt" > r."studentReadAt"))::int as "asStudent",
      count(*) filter (where r."lecturerId" = ${userId} and (r."lecturerReadAt" is null or m."createdAt" > r."lecturerReadAt"))::int as "asLecturer"
    from "SupervisionMessage" m
    join "SupervisionRequest" r on r.id = m."requestId"
    where m."authorId" <> ${userId} and (r."studentId" = ${userId} or r."lecturerId" = ${userId})`;
  return rows[0] ?? { asStudent: 0, asLecturer: 0 };
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export interface MessageView {
  id: string;
  mine: boolean;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface Conversation {
  item: SupervisionItem;
  /** The caller's side. */
  side: "student" | "lecturer";
  studentName: string;
  lecturerName: string;
  open: boolean;
  messages: MessageView[];
}

/** How many messages the chat page loads at first. */
const FIRST_LOAD = 300;

/** Which of these people are active members of the institution (not removed, not waiting for approval, not revoked). */
async function activeMembers(institutionId: string, userIds: string[]): Promise<Set<string>> {
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId, userId: { in: userIds }, removedAt: null, pendingApproval: false, institution: { status: { not: "revoked" } } },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

/**
 * The supervision, when the caller is its student or lecturer AND still an active member of its institution: someone
 * removed from the university loses the chat at once. `bothActive` says whether the other side is still a member
 * too; the chat only takes new messages while both are.
 */
async function participantRow(userId: string, requestId: string) {
  if (typeof requestId !== "string" || !requestId) return null;
  const row = await prisma.supervisionRequest.findFirst({ where: { id: requestId, OR: [{ studentId: userId }, { lecturerId: userId }] }, select: ITEM_SELECT });
  if (!row) return null;
  const active = await activeMembers(row.institutionId, [row.studentId, row.lecturerId]);
  if (!active.has(userId)) return null;
  return { ...row, bothActive: active.has(row.studentId) && active.has(row.lecturerId) };
}

/** New messages only while the lecturer supervises and both people are still members of the university. */
const openFor = (row: { status: string; bothActive: boolean }) => chatOpen(row.status) && row.bothActive;

function viewOf(userId: string, row: ItemRow, m: { id: string; authorId: string; body: string; createdAt: Date }): MessageView {
  return {
    id: m.id,
    mine: m.authorId === userId,
    authorName: m.authorId === row.studentId ? row.student.displayName : row.lecturer.displayName,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  };
}

async function markRead(userId: string, row: ItemRow) {
  await prisma.supervisionRequest.update({
    where: { id: row.id },
    data: row.studentId === userId ? { studentReadAt: new Date() } : { lecturerReadAt: new Date() },
  });
}

/** The chat for one supervision, for its student or lecturer only; marks it read. null when the caller isn't in it. */
export async function conversationFor(userId: string, requestId: string): Promise<Conversation | null> {
  const row = await participantRow(userId, requestId);
  if (!row) return null;
  const latest = await prisma.supervisionMessage.findMany({
    where: { requestId: row.id },
    orderBy: { createdAt: "desc" },
    take: FIRST_LOAD,
    select: { id: true, authorId: true, body: true, createdAt: true },
  });
  const item = await toItem(userId, row);
  if (item.unread) await markRead(userId, row);
  return {
    item: { ...item, unread: 0 },
    side: row.studentId === userId ? "student" : "lecturer",
    studentName: row.student.displayName,
    lecturerName: row.lecturer.displayName,
    open: openFor(row),
    messages: latest.reverse().map((m) => viewOf(userId, row, m)),
  };
}

/** Messages after `after` (the chat page's poll), and the supervision's status. Marks them read. */
export async function messagesSince(userId: string, requestId: string, after: Date | null): Promise<R<{ status: string; open: boolean; messages: MessageView[] }>> {
  const row = await participantRow(userId, requestId);
  if (!row) return fail("Chat not found.");
  const rows = await prisma.supervisionMessage.findMany({
    where: { requestId: row.id, ...(after ? { createdAt: { gt: after } } : {}) },
    orderBy: { createdAt: "asc" },
    take: FIRST_LOAD,
    select: { id: true, authorId: true, body: true, createdAt: true },
  });
  if (rows.some((m) => m.authorId !== userId)) await markRead(userId, row);
  return { ok: true, status: row.status, open: openFor(row), messages: rows.map((m) => viewOf(userId, row, m)) };
}

/** Sends a chat message. The other side gets a notification when this starts new unread messages for them. */
export async function postMessage(userId: string, requestId: string, raw: unknown): Promise<R<{ message: MessageView }>> {
  const row = await participantRow(userId, requestId);
  if (!row) return fail("Chat not found.");
  if (!chatOpen(row.status)) return fail(row.status === "pending" ? "The chat opens once the lecturer accepts." : "This supervision has ended; the chat is read-only.");
  if (!row.bothActive) return fail("The other person is no longer a member of this university, so the chat is read-only.");
  const body = cleanMessage(raw);
  if (!body) return fail("Write a message first.");

  const asStudent = row.studentId === userId;
  const otherId = asStudent ? row.lecturerId : row.studentId;
  const otherReadAt = asStudent ? row.lecturerReadAt : row.studentReadAt;
  const [recent, alreadyUnread] = await Promise.all([
    prisma.supervisionMessage.count({ where: { authorId: userId, createdAt: { gt: new Date(Date.now() - 60_000) } } }),
    prisma.supervisionMessage.count({ where: { requestId: row.id, authorId: userId, ...(otherReadAt ? { createdAt: { gt: otherReadAt } } : {}) } }),
  ]);
  if (recent >= MAX_MESSAGES_PER_MINUTE) return fail("You're sending messages very fast. Wait a moment.");

  const now = new Date();
  const created = await prisma.supervisionMessage.create({ data: { requestId: row.id, authorId: userId, body }, select: { id: true, authorId: true, body: true, createdAt: true } });
  await prisma.supervisionRequest.update({
    where: { id: row.id },
    data: { lastMessageAt: created.createdAt, ...(asStudent ? { studentReadAt: now } : { lecturerReadAt: now }) },
  });
  if (alreadyUnread === 0) {
    const name = asStudent ? row.student.displayName : row.lecturer.displayName;
    await notify(otherId, `New message from ${name} about ${quote(row.topic)} in your supervision chat.`);
  }
  return { ok: true, message: viewOf(userId, row, created) };
}
