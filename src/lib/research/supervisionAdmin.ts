import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Supervision for the institution's owners and admins (Institution Console > Supervision): who supervises whom, and
 * the two things an admin may do about it: end a supervision, or move the student to another lecturer. Lecturers and
 * students manage their own requests in the Research Studio (lib/research/supervision.ts). Callers check the console
 * ability (manage_members) first; every function here also checks the request belongs to the caller's institution.
 */

type R = { ok: true } | { ok: false; status: number; error: string };
const fail = (error: string, status = 409): R => ({ ok: false, status, error });

const quote = (topic: string) => `"${topic.length > 80 ? `${topic.slice(0, 77)}...` : topic}"`;

export interface InstitutionSupervisionRow {
  id: string;
  status: string;
  topic: string;
  studentName: string;
  lecturerId: string;
  lecturerName: string;
  paperTitle: string | null;
  createdAt: string;
  answeredAt: string | null;
  lastMessageAt: string | null;
}

export interface LecturerOption {
  userId: string;
  name: string;
  acceptingStudents: boolean;
}

/** The institution's waiting and running supervisions (and those ended in the last 90 days), plus its lecturers. */
export async function institutionSupervisions(institutionId: string): Promise<{ rows: InstitutionSupervisionRow[]; lecturers: LecturerOption[] }> {
  const since = new Date(Date.now() - 90 * 86_400_000);
  const [rows, lecturers] = await Promise.all([
    prisma.supervisionRequest.findMany({
      where: { institutionId, OR: [{ status: { in: ["pending", "accepted"] } }, { status: "ended", endedAt: { gte: since } }] },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 500,
      select: {
        id: true,
        status: true,
        topic: true,
        createdAt: true,
        answeredAt: true,
        lastMessageAt: true,
        lecturerId: true,
        student: { select: { displayName: true } },
        lecturer: { select: { displayName: true } },
        paper: { select: { title: true } },
      },
    }),
    prisma.institutionMember.findMany({
      where: { institutionId, role: "lecturer", removedAt: null, pendingApproval: false },
      select: { userId: true, acceptingStudents: true, user: { select: { displayName: true } } },
      orderBy: { user: { displayName: "asc" } },
      take: 500,
    }),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      status: r.status,
      topic: r.topic,
      studentName: r.student.displayName,
      lecturerId: r.lecturerId,
      lecturerName: r.lecturer.displayName,
      paperTitle: r.paper ? r.paper.title || "Untitled paper" : null,
      createdAt: r.createdAt.toISOString(),
      answeredAt: r.answeredAt?.toISOString() ?? null,
      lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
    })),
    lecturers: lecturers.map((l) => ({ userId: l.userId, name: l.user.displayName, acceptingStudents: l.acceptingStudents })),
  };
}

async function notifyMany(userIds: string[], text: string) {
  if (userIds.length) await prisma.notification.createMany({ data: [...new Set(userIds)].map((userId) => ({ userId, type: "system", text: text.slice(0, 500) })) });
}

/** An admin ends a running supervision (or closes a waiting request). The lecturer leaves the paper; both are told. */
export async function adminEndSupervision(admin: { userId: string; institutionId: string }, requestId: string): Promise<R> {
  const req = await prisma.supervisionRequest.findFirst({
    where: { id: requestId, institutionId: admin.institutionId, status: { in: ["pending", "accepted"] } },
    select: { id: true, status: true, studentId: true, lecturerId: true, paperId: true, topic: true },
  });
  if (!req) return fail("This supervision isn't running any more.");
  const ok = await prisma.$transaction(async (tx) => {
    const claimed = await tx.supervisionRequest.updateMany({
      where: { id: req.id, status: req.status },
      data: req.status === "accepted" ? { status: "ended", endedAt: new Date() } : { status: "cancelled" },
    });
    if (!claimed.count) return false;
    if (req.status === "accepted" && req.paperId) {
      await tx.paperMember.deleteMany({ where: { paperId: req.paperId, userId: req.lecturerId, role: { in: ["supervisor", "co_supervisor"] } } });
    }
    return true;
  });
  if (!ok) return fail("This supervision isn't running any more.");
  await notifyMany(
    [req.studentId, req.lecturerId],
    req.status === "accepted"
      ? `Your university ended the supervision ${quote(req.topic)}. The chat stays readable in the Research Studio.`
      : `Your university closed the supervision request ${quote(req.topic)}.`,
  );
  return { ok: true };
}

/**
 * An admin moves a student to another lecturer of the institution: the current supervision ends (the old lecturer
 * leaves the paper), and a running supervision with the new lecturer starts at once (they become the paper's
 * supervisor). Everyone involved is told. Saved in one transaction.
 */
export async function adminReassignSupervision(admin: { userId: string; institutionId: string }, requestId: string, newLecturerId: string): Promise<R> {
  const req = await prisma.supervisionRequest.findFirst({
    where: { id: requestId, institutionId: admin.institutionId, status: { in: ["pending", "accepted"] } },
    select: { id: true, status: true, studentId: true, lecturerId: true, paperId: true, topic: true, message: true },
  });
  if (!req) return fail("This supervision isn't running any more.");
  if (newLecturerId === req.lecturerId) return fail("Choose a different lecturer.");
  if (newLecturerId === req.studentId) return fail("A student can't supervise themselves.");
  const [lecturer, student] = await Promise.all([
    prisma.institutionMember.findFirst({ where: { institutionId: admin.institutionId, userId: newLecturerId, role: "lecturer", removedAt: null, pendingApproval: false }, select: { user: { select: { displayName: true } } } }),
    prisma.institutionMember.findFirst({ where: { institutionId: admin.institutionId, userId: req.studentId, removedAt: null, pendingApproval: false }, select: { id: true } }),
  ]);
  if (!lecturer) return fail("That lecturer isn't an active lecturer of your university.");
  if (!student) return fail("This student is no longer a member of your university.");

  const now = new Date();
  try {
    const ok = await prisma.$transaction(async (tx) => {
      const claimed = await tx.supervisionRequest.updateMany({
        where: { id: req.id, status: req.status },
        data: req.status === "accepted" ? { status: "ended", endedAt: now } : { status: "cancelled" },
      });
      if (!claimed.count) return false;
      if (req.paperId) {
        await tx.paperMember.deleteMany({ where: { paperId: req.paperId, userId: req.lecturerId, role: { in: ["supervisor", "co_supervisor"] } } });
        await tx.paperMember.upsert({
          where: { paperId_userId: { paperId: req.paperId, userId: newLecturerId } },
          update: { role: "supervisor" },
          create: { paperId: req.paperId, userId: newLecturerId, role: "supervisor", invitedById: admin.userId },
        });
      }
      await tx.supervisionRequest.create({
        data: {
          institutionId: admin.institutionId,
          studentId: req.studentId,
          lecturerId: newLecturerId,
          paperId: req.paperId,
          topic: req.topic,
          message: req.message,
          status: "accepted",
          answeredAt: now,
          answerNote: "Assigned by the university.",
        },
      });
      return true;
    });
    if (!ok) return fail("This supervision isn't running any more.");
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      return fail("The student already has a request with that lecturer. End or answer that one instead.");
    throw e;
  }
  await notifyMany([req.studentId], `Your university assigned ${lecturer.user.displayName} to supervise ${quote(req.topic)}. Your chat with them is under Supervisors in the Research Studio.`);
  await notifyMany([newLecturerId], `Your university asked you to supervise ${quote(req.topic)}. It's on your Supervising page in the Research Studio.`);
  await notifyMany([req.lecturerId], `Your university moved the supervision ${quote(req.topic)} to another lecturer.`);
  return { ok: true };
}
