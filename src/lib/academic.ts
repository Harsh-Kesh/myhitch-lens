import "server-only";

import type { AcademicAccessRequest, AcademicRequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { emailDomainOf, type AcademicRequestInput } from "@/lib/academicRequest";

/**
 * Lens Academic access. It is off for everyone until a university requests it and MYHitch NexBoard approves the request.
 * An approved request opens Lens Academic to the account that sent it and to every account whose email is on the
 * institution's domain (or a subdomain of it, e.g. staff.uni.edu.au under uni.edu.au).
 */

/** Requests one contact email may send in a day: stops a form being replayed. */
const DAILY_LIMIT_PER_EMAIL = 3;

/** "a@staff.uni.edu.au" -> ["staff.uni.edu.au", "uni.edu.au", "edu.au"]: every domain the address sits under. */
function domainsAbove(email: string): string[] {
  const domain = emailDomainOf(email);
  if (!domain) return [];
  const parts = domain.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."));
  return out;
}

export interface AcademicAccess {
  enabled: boolean;
  /** The approved institution that gives access, when there is one. */
  institution: { name: string; emailDomain: string } | null;
}

/** Whether Lens Academic is on for this account, and through which institution. */
export async function academicAccessFor(userId: string): Promise<AcademicAccess> {
  const email = (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? "";
  const domains = domainsAbove(email);
  const approved = await prisma.academicAccessRequest.findFirst({
    where: { status: "approved", OR: [{ requestedById: userId }, ...(domains.length ? [{ emailDomain: { in: domains } }] : [])] },
    orderBy: { decidedAt: "desc" },
    select: { institutionName: true, emailDomain: true },
  });
  return approved
    ? { enabled: true, institution: { name: approved.institutionName, emailDomain: approved.emailDomain } }
    : { enabled: false, institution: null };
}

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

/** Saves a checked request as pending. One open request per domain: a second one is answered with where the first stands. */
export async function createAcademicRequest(input: AcademicRequestInput, requestedById: string | null): Promise<CreateResult> {
  const existing = await prisma.academicAccessRequest.findFirst({
    where: { emailDomain: input.emailDomain, status: { in: ["pending", "approved"] } },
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
 * NexBoard's decision. "approved" turns Lens Academic on for the institution's domain; "rejected" turns it off again
 * (it also revokes an earlier approval). The account that sent the request, if any, gets a notification.
 */
export async function decideAcademicRequest(id: string, decision: "approved" | "rejected", note: string | null) {
  const current = await prisma.academicAccessRequest.findUnique({ where: { id }, select: { id: true } });
  if (!current) return null;
  const row = await prisma.academicAccessRequest.update({
    where: { id },
    data: { status: decision, decisionNote: note, decidedAt: new Date() },
  });
  if (row.requestedById) {
    await prisma.notification.create({
      data: {
        userId: row.requestedById,
        type: "system",
        text:
          decision === "approved"
            ? `Lens Academic is now on for ${row.institutionName}. Open it from the sidebar.`
            : `Your Lens Academic request for ${row.institutionName} was not approved.${note ? ` ${note}` : ""}`,
      },
    });
  }
  return requestForNexboard(row);
}
