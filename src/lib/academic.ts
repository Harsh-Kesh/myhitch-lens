import "server-only";

import { cache } from "react";

import type { AcademicAccessRequest, AcademicRequestStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AcademicRequestInput } from "@/lib/academicRequest";
import { queueAcademicRejectionEmail } from "@/lib/email/outbox";
import { rorUrl } from "@/lib/ror";
import { institutionReadable, roleCan, type InstitutionRoleName } from "@/lib/institutionRules";
import {
  autoJoin,
  createInstitutionFromRequest,
  findMembership,
  revokeInstitutionOfRequest,
} from "@/lib/institutions";

/**
 * Lens Academic access. It is off for everyone until a university requests it and MYHitch NexBoard approves the request.
 * Approval creates the institution (lib/institutions.ts). Its members read the feed: the owner who accepted the
 * invitation, people the admins invite, and students who sign in with an email on one of its verified student domains.
 * Until the owner has verified a domain, the account that sent the request can read too, but only when that account's own
 * (sign-in verified) email is the contact email named on the request. Anyone else, even on the
 * university's email domain, is a plain author or reader with no university section.
 */

/** Requests one contact email may send in a day: stops a form being replayed. */
const DAILY_LIMIT_PER_EMAIL = 3;

export interface AcademicAccess {
  enabled: boolean;
  /** The institution that gives access, when there is one. */
  institution: { name: string; emailDomain: string } | null;
  /** The account's role in that institution, when it is a member. */
  role: InstitutionRoleName | null;
  /** True when the account may open the Institution Console (owners, admins, editors). */
  console: boolean;
  /** Institution invitations waiting for this account's email. */
  pendingInvites: number;
}

/** Whether Lens Academic is on for this account, and through which institution. */
// Cached per request (the layout and some pages both ask). The reads that do not depend on each other go out
// together, so this costs two database round-trips instead of up to six.
export const academicAccessFor = cache(async (userId: string): Promise<AcademicAccess> => {
  const [user, found, approvedRequest] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
    findMembership(userId),
    prisma.academicAccessRequest.findFirst({
      where: { status: "approved", requestedById: userId },
      orderBy: { decidedAt: "desc" },
      select: { id: true, institutionName: true, emailDomain: true, contactEmail: true, institution: { select: { status: true } } },
    }),
  ]);
  const email = user?.email ?? "";
  const [member, pendingInvites] = await Promise.all([
    // same as resolveMembership: an existing membership, else a join by email domain
    found ?? (email ? autoJoin(userId, email) : Promise.resolve(null)),
    email
      ? prisma.institutionInvite.count({
          where: { email: email.trim().toLowerCase(), acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() }, institution: { status: { not: "revoked" } } },
        })
      : Promise.resolve(0),
  ]);
  const OFF: AcademicAccess = { enabled: false, institution: null, role: null, console: false, pendingInvites };
  if (member) {
    if (!institutionReadable(member.institution.status)) return OFF;
    return {
      enabled: true,
      institution: { name: member.institution.name, emailDomain: "" },
      role: member.role,
      console: roleCan(member.role, "view_console"),
      pendingInvites,
    };
  }

  // Before the owner has verified a domain: the account that sent the request can read (not everyone on its domain), and
  // only when it signed in with the contact email the request named. Typing a staff address into the form while signed
  // in as someone else gives nothing.
  const approved = approvedRequest;
  if (!approved || !email || approved.contactEmail.trim().toLowerCase() !== email.trim().toLowerCase()) return OFF;
  // A request approved before institutions existed gets its institution now, with the owner invitation.
  if (!approved.institution) await createInstitutionFromRequest(approved.id);
  else if (!institutionReadable(approved.institution.status)) return OFF;
  return { enabled: true, institution: { name: approved.institutionName, emailDomain: approved.emailDomain }, role: null, console: false, pendingInvites };
});

/** The latest request this account sent, so the request page can say where it stands. */
export async function myLatestAcademicRequest(userId: string) {
  return prisma.academicAccessRequest.findFirst({
    where: { requestedById: userId },
    orderBy: { createdAt: "desc" },
    select: { institutionName: true, status: true, createdAt: true, decisionNote: true },
  });
}

export type CreateResult =
  | { ok: true; id: string }
  | { ok: false; reason: "already_pending" | "already_approved" | "too_many"; institution?: string };

/**
 * Saves a checked request as pending. One open request per domain and per institution (its ROR id): a second one is
 * answered with where the first stands.
 */
export async function createAcademicRequest(input: AcademicRequestInput, requestedById: string | null): Promise<CreateResult> {
  const existing = await prisma.academicAccessRequest.findFirst({
    where: { OR: [{ emailDomain: input.emailDomain }, { rorId: input.rorId }], status: { in: ["pending", "approved"] } },
    orderBy: { createdAt: "desc" },
    select: { status: true, institutionName: true },
  });
  if (existing?.status === "approved") return { ok: false, reason: "already_approved", institution: existing.institutionName };
  if (existing?.status === "pending") return { ok: false, reason: "already_pending", institution: existing.institutionName };

  const since = new Date(Date.now() - 86_400_000);
  const recent = await prisma.academicAccessRequest.count({ where: { contactEmail: input.contactEmail, createdAt: { gte: since } } });
  if (recent >= DAILY_LIMIT_PER_EMAIL) return { ok: false, reason: "too_many" };

  const row = await prisma.academicAccessRequest.create({ data: { ...input, requestedById }, select: { id: true } });
  return { ok: true, id: row.id };
}

/** What NexBoard sees for each request. */
export function requestForNexboard(r: AcademicAccessRequest) {
  return {
    id: r.id,
    status: r.status,
    institution: {
      name: r.institutionName,
      type: r.institutionType,
      /** ROR id and record link, so the reviewer can check the institution in the registry. */
      rorId: r.rorId,
      rorUrl: r.rorId ? rorUrl(r.rorId) : null,
      website: r.website,
      emailDomain: r.emailDomain,
      country: r.country,
      department: r.department,
      academicStaff: r.academicStaff,
      students: r.students,
    },
    contact: { name: r.contactName, role: r.contactRole, email: r.contactEmail, phone: r.contactPhone },
    uses: r.uses,
    message: r.message,
    hasLensAccount: r.requestedById !== null,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}

export async function listAcademicRequests(status: AcademicRequestStatus | null) {
  const rows = await prisma.academicAccessRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return rows.map(requestForNexboard);
}

/**
 * NexBoard's decision. "approved" creates the institution and its Owner invitation (lib/institutions.ts); "rejected"
 * turns it off again (it also revokes an earlier approval and its institution). The account that sent the request,
 * if any, gets a notification.
 */
export async function decideAcademicRequest(
  id: string,
  decision: "approved" | "rejected",
  note: string | null,
  /** The status NexBoard saw when the reviewer decided; when given and no longer current, nothing changes. */
  previous?: AcademicRequestStatus,
): Promise<ReturnType<typeof requestForNexboard> | "stale" | null> {
  const current = await prisma.academicAccessRequest.findUnique({ where: { id } });
  if (!current) return null;
  if (previous && current.status !== previous) return "stale";
  // The same decision again (a retry after a timeout, a double click) changes nothing: in particular it doesn't bring
  // back an institution revoked since, and doesn't notify the requester twice.
  if (current.status === decision) return requestForNexboard(current);
  // Claimed on the status read above, so two decisions sent at once can't both apply.
  const claimed = await prisma.academicAccessRequest.updateMany({
    where: { id, status: current.status },
    data: { status: decision, decisionNote: note, decidedAt: new Date() },
  });
  if (claimed.count === 0) return "stale";
  const row = (await prisma.academicAccessRequest.findUnique({ where: { id } }))!;
  // A request rejected earlier and now approved is a deliberate new decision: its revoked institution comes back.
  // A newly created institution has already told the requester and the contact (createInstitutionFromRequest), and a
  // revoked one its owners and admins, so nobody hears about one decision twice.
  let alreadyTold: string[] = [];
  if (decision === "approved") {
    const made = await createInstitutionFromRequest(row.id, { revive: current.status === "rejected" });
    if (made?.created) return requestForNexboard(row);
  } else {
    alreadyTold = await revokeInstitutionOfRequest(row.id, note);
  }
  if (row.requestedById && !alreadyTold.includes(row.requestedById)) {
    await prisma.notification.create({
      data: {
        userId: row.requestedById,
        type: "system",
        text:
          decision === "approved"
            ? `Lens Academic is now on for ${row.institutionName}. Open the Institution Console to accept the Owner invitation and set it up.`
            : `Your Lens Academic request for ${row.institutionName} was not approved.${note ? ` ${note}` : ""}`,
      },
    });
  } else if (decision === "rejected" && !row.requestedById && current.status === "pending") {
    // Sent without signing in: no account, so no bell. The contact email hears it directly (a revoked approval has
    // already told its owners and admins).
    await queueAcademicRejectionEmail({ to: row.contactEmail, institution: row.institutionName, note });
  }
  return requestForNexboard(row);
}
