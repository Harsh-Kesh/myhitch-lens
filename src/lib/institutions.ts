import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import { resolveTxt } from "node:dns/promises";

import { Prisma, type InstitutionRole } from "@/generated/prisma/client";

import { queueInviteEmail } from "@/lib/email/outbox";
import { loadPortalBusiness, loadPortalProfile, PortalDbError } from "@/lib/portalDb";
import { prisma } from "@/lib/prisma";
import {
  addMonths,
  canChangeRole,
  claimableDomain,
  coveredByVerified,
  dnsRecordsMatch,
  domainsAbove,
  emailProvesDomain,
  institutionOpen,
  matchDomain,
  roleCan,
  slugify,
  type InstitutionAbility,
  type InstitutionRoleName,
} from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";

/**
 * Lens Academic institutions on the server: the workspace NexBoard's approval creates, the owner invite, auto-join by
 * verified email domain, members, departments and domains. The rules themselves are in lib/institutionRules.ts.
 */

/** How long an invitation stays open. */
const INVITE_DAYS = 30;
/** The domain and owner are re-checked once a year. */
const RECHECK_MONTHS = 12;

export type Result<T = object> = { ok: false; error: string; status: number } | ({ ok: true } & T);
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

const token = () => randomBytes(16).toString("hex");

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await prisma.institution.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${token().slice(0, 6)}`;
}

/**
 * A bell notification for each account; it's emailed too (lib/email/outbox.ts). `emailed: true` when the person gets
 * their own email about it already (an invitation), so they don't get two.
 */
async function notify(userIds: string[], text: string, opts: { emailed?: boolean } = {}) {
  const ids = [...new Set(userIds)];
  const emailedAt = opts.emailed ? new Date() : null;
  if (ids.length) await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, type: "system", text, emailedAt })) });
}

/**
 * Where an invitation email's button goes. Students: their university's sign-in. The Owner: the MYHitch business
 * sign-up (the owner holds a business profile, see hasBusinessProfile). Staff: the light sign-up (a password the
 * first time, no business details: they work under the owner). Both then open the Institution Console.
 */
function invitePath(role: string, slug: string): string {
  if (role === "student") return `/auth/student?u=${encodeURIComponent(slug)}`;
  return `/auth/login?mode=signin&flow=${role === "owner" ? "business" : "member"}&next=%2Finstitution`;
}

export const BUSINESS_PROFILE_NEEDED =
  "To be the owner, set up your MYHitch business profile first (MYHitch Business), then accept the invitation here.";

/**
 * An institution's Owner holds a MYHitch business profile (the portal's business sign-up: the institution's details).
 * Staff and students don't: they work under the owner. Null when the portal couldn't be checked (fail closed).
 */
export async function hasBusinessProfile(userId: string): Promise<boolean | null> {
  const identity = await prisma.platformIdentity.findUnique({ where: { userId }, select: { myhitchId: true } });
  if (!identity) return false;
  try {
    const profile = await loadPortalProfile(identity.myhitchId);
    if (!profile) return false;
    const business = await loadPortalBusiness(profile.profileId);
    return Boolean(business && (business.legalEntityName?.trim() || business.tradingName?.trim()));
  } catch (e) {
    if (e instanceof PortalDbError) {
      console.error("[institutions] couldn't check the business profile", { error: e.name });
      return null;
    }
    throw e;
  }
}

/** Owners and admins of an institution (for alerts). */
export async function institutionManagers(institutionId: string): Promise<string[]> {
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId, removedAt: null, role: { in: ["owner", "admin"] } },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

// ── Created by NexBoard's approval ──────────────────────────────────────────────────────────────────────────────────

/**
 * Step 4 of the plan: make the institution from an approved request, with its email domain (not yet verified), the
 * department named on the request, and an Owner invitation for the contact. Running it again for the same request
 * does nothing new. A revoked institution comes back (waiting for its owner again if it has none) only with
 * `revive`, which decideAcademicRequest passes for a request that was rejected and is now approved again; never for a
 * repeated or late approval.
 */
export async function createInstitutionFromRequest(
  requestId: string,
  opts: { revive?: boolean } = {},
): Promise<{ id: string; created: boolean } | null> {
  const request = await prisma.academicAccessRequest.findUnique({
    where: { id: requestId },
    include: { institution: { select: { id: true, status: true } } },
  });
  if (!request) return null;

  if (request.institution) {
    if (request.institution.status === "revoked" && opts.revive) {
      const owners = await prisma.institutionMember.count({ where: { institutionId: request.institution.id, role: "owner", removedAt: null } });
      await prisma.institution.update({
        where: { id: request.institution.id },
        data: { status: owners > 0 ? "active" : "pending_owner", statusNote: null },
      });
    }
    return { id: request.institution.id, created: false };
  }

  const domainTaken = await prisma.institutionDomain.findUnique({ where: { domain: request.emailDomain }, select: { id: true } });
  let institutionId: string;
  let slug: string;
  let ownerInvite: { id: string; email: string; expiresAt: Date } | null;
  try {
    const created = await prisma.institution.create({
      data: {
        slug: await uniqueSlug(request.institutionName),
        name: request.institutionName,
        type: request.institutionType,
        website: request.website,
        country: request.country,
        requestId: request.id,
        recheckDueAt: addMonths(new Date(), RECHECK_MONTHS),
        ...(domainTaken ? {} : { domains: { create: { domain: request.emailDomain, dnsToken: token() } } }),
        ...(request.department?.trim() ? { departments: { create: { name: request.department.trim().slice(0, 120) } } } : {}),
        invites: {
          create: {
            email: request.contactEmail.trim().toLowerCase(),
            role: "owner",
            expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
          },
        },
      },
      select: { id: true, slug: true, invites: { select: { id: true, email: true, expiresAt: true } } },
    });
    institutionId = created.id;
    slug = created.slug;
    ownerInvite = created.invites[0] ?? null;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const again = await prisma.institution.findUnique({ where: { requestId: request.id }, select: { id: true } });
    if (!again) throw e;
    return { id: again.id, created: false };
  }

  // The contact already has a Lens account with a MYHitch business profile (say, an author who applied): they are the
  // Owner straight away, and the Institution Console opens from their own dashboard. Otherwise the Owner invitation
  // waits for them (by email: they may have no account yet, and the owner signs up through the business sign-up).
  const contact = await prisma.user.findUnique({ where: { email: request.contactEmail.trim().toLowerCase() }, select: { id: true } });
  let ownerNow = false;
  if (contact && ownerInvite) ownerNow = (await acceptInvite(contact.id, ownerInvite.id)).ok;
  if (ownerInvite && !ownerNow) {
    await queueInviteEmail({
      to: ownerInvite.email,
      institution: request.institutionName,
      role: "owner",
      invitedBy: null,
      acceptPath: invitePath("owner", slug),
      expiresAt: ownerInvite.expiresAt,
    });
  }

  // In Lens too: to the account that sent the request, and to any account on the contact email (which got the
  // invitation by email, so then its bell notification isn't emailed again).
  const text = ownerNow
    ? `${request.institutionName} is approved for Lens Academic, and you're its Owner. Open the Institution Console to invite your staff and students.`
    : `${request.institutionName} is approved for Lens Academic. Set up your MYHitch business profile if you haven't, then accept the Owner invitation in the Institution Console.`;
  if (contact) await notify([contact.id], text, { emailed: !ownerNow });
  if (request.requestedById && request.requestedById !== contact?.id) {
    await notify(
      [request.requestedById],
      `${request.institutionName} is approved for Lens Academic. The Owner invitation went to ${request.contactEmail.trim().toLowerCase()}: whoever uses that address sets it up.`,
    );
  }
  return { id: institutionId, created: true };
}

/**
 * NexBoard rejecting a request it had approved revokes its institution, and its owners and admins are told (they lose
 * the console and the feed at once). Returns who was told, so the caller doesn't notify them a second time.
 */
export async function revokeInstitutionOfRequest(requestId: string, note: string | null): Promise<string[]> {
  const inst = await prisma.institution.findFirst({ where: { requestId, status: { not: "revoked" } }, select: { id: true, name: true } });
  if (!inst) return [];
  const res = await prisma.institution.updateMany({ where: { id: inst.id, status: { not: "revoked" } }, data: { status: "revoked", statusNote: note } });
  if (res.count === 0) return [];
  const managers = await prisma.institutionMember.findMany({
    where: { institutionId: inst.id, removedAt: null, role: { in: ["owner", "admin"] } },
    select: { userId: true },
  });
  const ids = [...new Set(managers.map((m) => m.userId))];
  if (ids.length) await notify(ids, `MYHitch has turned off Lens Academic for ${inst.name}.${note ? ` ${note}` : ""} Contact MYHitch if you think this is a mistake.`);
  return ids;
}

// ── Membership ─────────────────────────────────────────────────────────────────────────────────────────────────────

const INSTITUTION_SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  website: true,
  country: true,
  status: true,
  statusNote: true,
  trustLevel: true,
  plan: true,
  planStartedAt: true,
  planEndsAt: true,
  studentsNeedApproval: true,
  staffNeedApproval: true,
  studentsJoinNeedApproval: true,
  showOnPublicLens: true,
  about: true,
  logoUrl: true,
  recheckDueAt: true,
  consortiumId: true,
  ssoConnection: true,
} satisfies Prisma.InstitutionSelect;

export type InstitutionRow = Prisma.InstitutionGetPayload<{ select: typeof INSTITUTION_SELECT }>;

export interface Membership {
  memberId: string;
  userId: string;
  role: InstitutionRoleName;
  departmentId: string | null;
  institution: InstitutionRow;
}

/** The account's current membership, if any (the oldest one that isn't removed, revoked or waiting for approval). */
export async function findMembership(userId: string): Promise<Membership | null> {
  const m = await prisma.institutionMember.findFirst({
    where: { userId, removedAt: null, pendingApproval: false, institution: { status: { not: "revoked" } } },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true, departmentId: true, institution: { select: INSTITUTION_SELECT } },
  });
  return m ? { memberId: m.id, userId, role: m.role, departmentId: m.departmentId, institution: m.institution } : null;
}

/**
 * Takes one of the institution's member places. The database locks, counts and adds in one step
 * (migration last_place_in_one_step), so people joining at the same moment never get more places than the plan has.
 */
async function takeMemberPlace(p: {
  institutionId: string;
  userId: string;
  limit: number | null;
  role: InstitutionRole;
  departmentId: string | null;
  joinedVia: "invite" | "domain";
  pendingApproval: boolean;
  inviteId: string | null;
}): Promise<"joined" | "full" | "exists"> {
  const [row] = await prisma.$queryRaw<{ result: "joined" | "full" | "exists" }[]>`
    SELECT lens_take_member_place(${randomUUID()}::text, ${p.institutionId}::text, ${p.userId}::text, ${p.limit}::integer, ${p.role}::text,
      ${p.departmentId}::text, ${p.joinedVia}::text, ${p.pendingApproval}::boolean, ${p.inviteId}::text) AS result`;
  return row.result;
}

/**
 * Step 7: a student who signs in with an email on a verified student domain of an active institution joins it as a
 * student. Not when they were removed from it, or when the plan has no member places left.
 *
 * A staff domain doesn't add anyone by itself: an author on a university's email domain stays a plain author (their
 * own workspace, no university section) until the university invites them. The staff domain still proves the
 * university, and still lets invited staff and the owner verify it.
 */
export async function autoJoin(userId: string, email: string): Promise<Membership | null> {
  const PLAN_LIMITS = await planLimits();
  const above = domainsAbove(email);
  if (!above.length) return null;
  const domains = await prisma.institutionDomain.findMany({
    where: { domain: { in: above }, verifiedAt: { not: null }, institution: { status: "active" } },
    select: { domain: true, studentDomain: true, institutionId: true, institution: { select: { name: true, plan: true, studentsJoinNeedApproval: true } } },
  });
  const match = matchDomain(email, domains);
  if (!match || !match.studentDomain) return null;

  const existing = await prisma.institutionMember.findUnique({
    where: { institutionId_userId: { institutionId: match.institutionId, userId } },
    select: { id: true },
  });
  if (existing) return null; // removed earlier: they don't come back by domain

  // Invited to this university: the invitation decides (its role, its school, no waiting for approval), and accepting
  // it uses the place it already holds. Joining by domain here would make an invited student staff on a staff domain,
  // or make them wait on a student domain, and would count them twice.
  const invited = await prisma.institutionInvite.findFirst({
    where: { institutionId: match.institutionId, email: email.trim().toLowerCase(), ...openInvite() },
    select: { id: true },
  });
  if (invited) return null;

  // A student domain of an institution that approves new students: they wait, with no access, until an owner or admin
  // approves them in Console > Students.
  const waits = match.studentDomain && match.institution.studentsJoinNeedApproval;
  const place = await takeMemberPlace({
    institutionId: match.institutionId,
    userId,
    limit: PLAN_LIMITS[match.institution.plan].members,
    role: match.studentDomain ? "student" : "staff",
    departmentId: null,
    joinedVia: "domain",
    pendingApproval: waits,
    inviteId: null,
  });
  if (place === "full") return null;
  if (place === "exists") return findMembership(userId);
  if (waits) {
    const who = (await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "A student";
    await notify(await institutionManagers(match.institutionId), `${who} asked to join ${match.institution.name} as a student. Approve them in Console > Students.`);
    await notify([userId], `You asked to join ${match.institution.name} as a student. You can start once it approves you.`);
    return null;
  }
  await notify([userId], `You joined ${match.institution.name} on Lens Academic. Your affiliation now shows on your profile and articles.`);
  return findMembership(userId);
}

/** The membership, joining by domain first when the account has none. */
export async function resolveMembership(userId: string): Promise<Membership | null> {
  const found = await findMembership(userId);
  if (found) return found;
  const email = (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email;
  return email ? autoJoin(userId, email) : null;
}

export function can(m: Membership | null, ability: InstitutionAbility): boolean {
  return !!m && roleCan(m.role, ability);
}

// ── Invitations ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface InviteView {
  id: string;
  institutionId: string;
  institutionName: string;
  role: InstitutionRoleName;
  email: string;
  expiresAt: string;
  createdAt: string;
}

const openInvite = () => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });

/** Invitations waiting for this email. */
export async function invitesForEmail(email: string): Promise<InviteView[]> {
  const rows = await prisma.institutionInvite.findMany({
    where: { email: email.trim().toLowerCase(), ...openInvite(), institution: { status: { not: "revoked" } } },
    orderBy: { createdAt: "asc" },
    select: { id: true, institutionId: true, role: true, email: true, expiresAt: true, createdAt: true, institution: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    institutionId: r.institutionId,
    institutionName: r.institution.name,
    role: r.role,
    email: r.email,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Step 5: accept an invitation. It must be addressed to the signed-in (portal-verified) email. Accepting the Owner
 * invitation activates the institution, starts the free pilot and verifies every domain the owner's email is on.
 */
export async function acceptInvite(userId: string, inviteId: string): Promise<Result<{ institutionId: string }>> {
  const PLAN_LIMITS = await planLimits();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return fail("Account not found.", 404);
  const invite = await prisma.institutionInvite.findUnique({
    where: { id: inviteId },
    include: { institution: { select: { id: true, name: true, status: true, plan: true } } },
  });
  if (!invite || invite.email !== user.email.trim().toLowerCase()) return fail("Invitation not found.", 404);
  if (invite.acceptedAt) return { ok: true, institutionId: invite.institutionId };
  if (invite.revokedAt || invite.expiresAt <= new Date()) return fail("This invitation has expired or was withdrawn.", 410);
  const inst = invite.institution;
  if (inst.status === "revoked") return fail("This institution's access has ended.", 410);
  if (inst.status === "suspended") return fail("This institution is suspended. New members can join once it is active again.", 409);
  if (inst.status === "pending_owner" && invite.role !== "owner") return fail("The institution's owner hasn't set it up yet.", 409);
  if (invite.role === "owner") {
    const business = await hasBusinessProfile(userId);
    if (business === null) return fail("We couldn't check your MYHitch business profile just now. Try again in a minute.", 503);
    if (!business) return fail(BUSINESS_PROFILE_NEEDED, 409);
  }

  const current = await prisma.institutionMember.findFirst({
    where: { userId, removedAt: null, institutionId: { not: inst.id }, institution: { status: { not: "revoked" } } },
    select: { id: true },
  });
  if (current) return fail("You already belong to another institution on Lens Academic.", 409);

  if (invite.role !== "owner") {
    const place = await takeMemberPlace({
      institutionId: inst.id,
      userId,
      limit: PLAN_LIMITS[inst.plan].members,
      role: invite.role,
      departmentId: invite.departmentId,
      joinedVia: "invite",
      pendingApproval: false,
      inviteId: invite.id,
    });
    if (place === "full") return fail(`${inst.name} has no member places left on its plan. Ask its admins to free one.`, 409);
    return { ok: true, institutionId: inst.id };
  }

  // The owner's place is always theirs, whatever the plan.

  const now = new Date();
  const activating = inst.status === "pending_owner";
  const domains = activating
    ? await prisma.institutionDomain.findMany({ where: { institutionId: inst.id, verifiedAt: null }, select: { id: true, domain: true } })
    : [];
  const proven = domains.filter((d) => emailProvesDomain(user.email, d.domain)).map((d) => d.id);

  await prisma.$transaction([
    prisma.institutionMember.upsert({
      where: { institutionId_userId: { institutionId: inst.id, userId } },
      create: { institutionId: inst.id, userId, role: invite.role, departmentId: invite.departmentId, joinedVia: "owner_invite" },
      update: { role: invite.role, removedAt: null, pendingApproval: false, ...(invite.departmentId ? { departmentId: invite.departmentId } : {}) },
    }),
    prisma.institutionInvite.update({ where: { id: invite.id }, data: { acceptedAt: now } }),
    ...(activating
      ? [
          prisma.institution.update({
            where: { id: inst.id },
            data: { status: "active", plan: "pilot", planStartedAt: now, planEndsAt: addMonths(now, PLAN_LIMITS.pilot.months) },
          }),
        ]
      : []),
    ...(proven.length
      ? [prisma.institutionDomain.updateMany({ where: { id: { in: proven } }, data: { verifiedAt: now, method: "owner_email" } })]
      : []),
  ]);
  return { ok: true, institutionId: inst.id };
}

export async function declineInvite(userId: string, inviteId: string): Promise<Result> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const invite = await prisma.institutionInvite.findUnique({ where: { id: inviteId }, select: { email: true, acceptedAt: true } });
  if (!user || !invite || invite.email !== user.email.trim().toLowerCase() || invite.acceptedAt) return fail("Invitation not found.", 404);
  await prisma.institutionInvite.update({ where: { id: inviteId }, data: { revokedAt: new Date() } });
  return { ok: true };
}

/** Places taken: members plus open invitations. */
export async function placesInUse(institutionId: string): Promise<number> {
  const [members, invites] = await Promise.all([
    prisma.institutionMember.count({ where: { institutionId, removedAt: null } }),
    prisma.institutionInvite.count({ where: { institutionId, ...openInvite(), role: { not: "owner" } } }),
  ]);
  return members + invites;
}

export async function inviteMember(
  actor: Membership,
  input: { email: string; role: InstitutionRoleName; departmentId: string | null },
  /** sendEmail: false when the caller sends its own email (lib/studentSignIn.ts createStudentAccounts). */
  opts: { sendEmail?: boolean } = {},
): Promise<Result<{ inviteId: string }>> {
  const PLAN_LIMITS = await planLimits();
  if (!institutionOpen(actor.institution.status)) return fail("Invitations are paused while the institution isn't active.", 409);
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{4,253}$/.test(email)) return fail("Enter a valid email address.");
  if (!canChangeRole({ userId: actor.userId, role: actor.role }, { userId: "", role: "student" }, input.role)) {
    return fail("You can't invite someone with that role.", 403);
  }
  if (input.departmentId && !(await departmentOf(actor.institution.id, input.departmentId))) return fail("Choose one of your departments.");

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const member = await prisma.institutionMember.findUnique({
      where: { institutionId_userId: { institutionId: actor.institution.id, userId: user.id } },
      select: { removedAt: true },
    });
    if (member && !member.removedAt) return fail("That person is already a member.", 409);
  }
  const pending = await prisma.institutionInvite.findFirst({ where: { institutionId: actor.institution.id, email, ...openInvite() }, select: { id: true } });
  if (pending) return fail("That email already has an open invitation.", 409);

  const limit = PLAN_LIMITS[actor.institution.plan].members;
  if (limit !== null && (await placesInUse(actor.institution.id)) >= limit) {
    return fail(`Your plan includes ${limit} members, and every place is taken or invited.`, 409);
  }

  const invite = await prisma.institutionInvite.create({
    data: {
      institutionId: actor.institution.id,
      email,
      role: input.role,
      departmentId: input.departmentId,
      invitedById: actor.userId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    },
    select: { id: true, expiresAt: true },
  });
  if (opts.sendEmail !== false) await sendInviteEmail(actor, { email, role: input.role, expiresAt: invite.expiresAt });
  if (user) {
    const where = input.role === "student" ? "Sign in as a student to join." : "Accept it in the Institution Console.";
    // The invitation email is the email: the bell notification isn't emailed again.
    await notify([user.id], `You're invited to join ${actor.institution.name} on Lens Academic. ${where}`, { emailed: true });
  }
  return { ok: true, inviteId: invite.id };
}

/** Email an invitation (queued; see lib/email/outbox.ts). False when email isn't set up on this server. */
export async function sendInviteEmail(
  actor: Membership,
  /** Without expiresAt, the open invitation for this email is looked up (nothing is sent if there's none). */
  invite: { email: string; role: InstitutionRoleName; expiresAt?: Date },
): Promise<boolean> {
  let expiresAt = invite.expiresAt;
  if (!expiresAt) {
    const open = await prisma.institutionInvite.findFirst({
      where: { institutionId: actor.institution.id, email: invite.email, role: invite.role, ...openInvite() },
      select: { expiresAt: true },
    });
    if (!open) return false;
    expiresAt = open.expiresAt;
  }
  const inviter = await prisma.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } });
  return queueInviteEmail({
    to: invite.email,
    institution: actor.institution.name,
    role: invite.role,
    invitedBy: inviter?.displayName?.trim() || null,
    acceptPath: invitePath(invite.role, actor.institution.slug),
    expiresAt,
  });
}

export async function revokeInvite(actor: Membership, inviteId: string): Promise<Result> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  const res = await prisma.institutionInvite.updateMany({
    where: { id: inviteId, institutionId: actor.institution.id, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return res.count ? { ok: true } : fail("Invitation not found.", 404);
}

// ── Members ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface MemberView {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  email: string;
  role: InstitutionRoleName;
  departmentId: string | null;
  departmentName: string | null;
  joinedVia: string;
  joinedAt: string;
  articles: number;
}

export async function listMembers(institutionId: string): Promise<MemberView[]> {
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId, removedAt: null, pendingApproval: false },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      userId: true,
      role: true,
      departmentId: true,
      joinedVia: true,
      createdAt: true,
      department: { select: { name: true } },
      user: { select: { displayName: true, username: true, email: true } },
    },
    take: 5000,
  });
  const counts = await prisma.article.groupBy({
    by: ["authorId"],
    where: { institutionId, authorId: { in: rows.map((r) => r.userId) } },
    _count: { _all: true },
  });
  const byAuthor = new Map(counts.map((c) => [c.authorId, c._count._all]));
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    displayName: r.user.displayName,
    username: r.user.username,
    email: r.user.email,
    role: r.role,
    departmentId: r.departmentId,
    departmentName: r.department?.name ?? null,
    joinedVia: r.joinedVia,
    joinedAt: r.createdAt.toISOString(),
    articles: byAuthor.get(r.userId) ?? 0,
  }));
}

export async function listInvites(institutionId: string): Promise<InviteView[]> {
  const rows = await prisma.institutionInvite.findMany({
    where: { institutionId, ...openInvite() },
    orderBy: { createdAt: "desc" },
    select: { id: true, institutionId: true, role: true, email: true, expiresAt: true, createdAt: true, institution: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    institutionId: r.institutionId,
    institutionName: r.institution.name,
    role: r.role,
    email: r.email,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

async function memberOf(institutionId: string, memberId: string) {
  return prisma.institutionMember.findFirst({
    where: { id: memberId, institutionId, removedAt: null },
    select: { id: true, userId: true, role: true },
  });
}

export async function changeMemberRole(actor: Membership, memberId: string, role: InstitutionRoleName): Promise<Result> {
  const target = await memberOf(actor.institution.id, memberId);
  if (!target) return fail("Member not found.", 404);
  if (!canChangeRole({ userId: actor.userId, role: actor.role }, target, role)) return fail("You can't change this member's role.", 403);
  await prisma.institutionMember.update({ where: { id: target.id }, data: { role: role as InstitutionRole } });
  await notify([target.userId], `Your role at ${actor.institution.name} on Lens Academic is now ${role}.`);
  return { ok: true };
}

export async function setMemberDepartment(actor: Membership, memberId: string, departmentId: string | null): Promise<Result> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  const target = await memberOf(actor.institution.id, memberId);
  if (!target) return fail("Member not found.", 404);
  if (departmentId && !(await departmentOf(actor.institution.id, departmentId))) return fail("Choose one of your departments.");
  await prisma.institutionMember.update({ where: { id: target.id }, data: { departmentId } });
  return { ok: true };
}

/** Removes a member. They keep their normal Lens account and their articles; joining by domain won't add them back. */
export async function removeMember(actor: Membership, memberId: string): Promise<Result> {
  const target = await memberOf(actor.institution.id, memberId);
  if (!target) return fail("Member not found.", 404);
  if (!canChangeRole({ userId: actor.userId, role: actor.role }, target, null)) return fail("You can't remove this member.", 403);
  await prisma.institutionMember.update({ where: { id: target.id }, data: { removedAt: new Date() } });
  return { ok: true };
}

// ── Departments ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DepartmentView {
  id: string;
  name: string;
  members: number;
  editors: number;
  articles: number;
}

async function departmentOf(institutionId: string, departmentId: string) {
  return prisma.department.findFirst({ where: { id: departmentId, institutionId }, select: { id: true, name: true } });
}

export async function listDepartments(institutionId: string): Promise<DepartmentView[]> {
  const rows = await prisma.department.findMany({
    where: { institutionId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      members: { where: { removedAt: null }, select: { role: true } },
      _count: { select: { articles: true } },
    },
  });
  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    members: d.members.length,
    editors: d.members.filter((m) => m.role === "editor").length,
    articles: d._count.articles,
  }));
}

const cleanName = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, 120);

export async function createDepartment(actor: Membership, rawName: string): Promise<Result<{ id: string }>> {
  const PLAN_LIMITS = await planLimits();
  if (!can(actor, "manage_departments")) return fail("Not allowed.", 403);
  const name = cleanName(rawName);
  if (name.length < 2) return fail("Give the department a name.");
  const limit = PLAN_LIMITS[actor.institution.plan].departments;
  if (limit !== null && (await prisma.department.count({ where: { institutionId: actor.institution.id } })) >= limit) {
    return fail(`Your plan includes ${limit} department${limit === 1 ? "" : "s"}. Upgrade to add more.`, 409);
  }
  try {
    const d = await prisma.department.create({ data: { institutionId: actor.institution.id, name }, select: { id: true } });
    return { ok: true, id: d.id };
  } catch (e) {
    if (isUniqueViolation(e)) return fail("There is already a department with that name.", 409);
    throw e;
  }
}

export async function renameDepartment(actor: Membership, departmentId: string, rawName: string): Promise<Result> {
  if (!can(actor, "manage_departments")) return fail("Not allowed.", 403);
  if (!(await departmentOf(actor.institution.id, departmentId))) return fail("Department not found.", 404);
  const name = cleanName(rawName);
  if (name.length < 2) return fail("Give the department a name.");
  try {
    await prisma.department.update({ where: { id: departmentId }, data: { name } });
    return { ok: true };
  } catch (e) {
    if (isUniqueViolation(e)) return fail("There is already a department with that name.", 409);
    throw e;
  }
}

/** Deletes a department. Its members and articles stay, without a department. */
export async function deleteDepartment(actor: Membership, departmentId: string): Promise<Result> {
  if (!can(actor, "manage_departments")) return fail("Not allowed.", 403);
  const res = await prisma.department.deleteMany({ where: { id: departmentId, institutionId: actor.institution.id } });
  return res.count ? { ok: true } : fail("Department not found.", 404);
}

// ── Domains (step 5) ───────────────────────────────────────────────────────────────────────────────────────────────

export interface DomainView {
  id: string;
  domain: string;
  verified: boolean;
  verifiedAt: string | null;
  method: string | null;
  studentDomain: boolean;
  /** the TXT record to add when verifying by DNS */
  dnsRecord: string;
}

export async function listDomains(institutionId: string): Promise<DomainView[]> {
  const rows = await prisma.institutionDomain.findMany({ where: { institutionId }, orderBy: { createdAt: "asc" } });
  return rows.map((d) => ({
    id: d.id,
    domain: d.domain,
    verified: !!d.verifiedAt,
    verifiedAt: d.verifiedAt?.toISOString() ?? null,
    method: d.method,
    studentDomain: d.studentDomain,
    dnsRecord: `myhitch-lens-verification=${d.dnsToken}`,
  }));
}

/**
 * Adds an email domain. It is verified at once when it sits under a domain the institution already verified, or when
 * the person adding it is signed in with an address exactly on it; otherwise it waits for its DNS record.
 */
/** How long an unverified domain claim holds the domain against other institutions. */
const UNVERIFIED_HOLD_MS = 72 * 3600_000;

export async function addDomain(actor: Membership, raw: string, studentDomain: boolean): Promise<Result<{ id: string; verified: boolean }>> {
  if (!can(actor, "manage_domains")) return fail("Not allowed.", 403);
  const domain = claimableDomain(raw);
  if (!domain) return fail("Enter your institution's own email domain, like uni.edu.au. Free mail and shared domains can't be added.");
  const [user, verified] = await Promise.all([
    prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true } }),
    prisma.institutionDomain.findMany({ where: { institutionId: actor.institution.id, verifiedAt: { not: null } }, select: { domain: true } }),
  ]);
  const method = coveredByVerified(domain, verified.map((v) => v.domain))
    ? "parent_domain"
    : user && emailProvesDomain(user.email, domain)
      ? "owner_email"
      : null;

  // An unverified claim proves nothing, so it mustn't lock a domain away from the university that owns it: one that
  // proves the domain takes it over at once, and anyone may take over a claim left unverified for UNVERIFIED_HOLD_MS.
  const held = await prisma.institutionDomain.findUnique({ where: { domain }, select: { id: true, institutionId: true, verifiedAt: true, createdAt: true } });
  if (held && held.institutionId !== actor.institution.id && !held.verifiedAt) {
    const stale = Date.now() - held.createdAt.getTime() > UNVERIFIED_HOLD_MS;
    if (method || stale) {
      await prisma.institutionDomain.deleteMany({ where: { id: held.id, verifiedAt: null } });
    } else {
      return fail("Another institution has started verifying that domain. If it's yours, add it while signed in with an email on it, or try again in a few days.", 409);
    }
  }
  try {
    const d = await prisma.institutionDomain.create({
      data: { institutionId: actor.institution.id, domain, studentDomain, dnsToken: token(), ...(method ? { verifiedAt: new Date(), method } : {}) },
      select: { id: true },
    });
    return { ok: true, id: d.id, verified: !!method };
  } catch (e) {
    if (isUniqueViolation(e)) return fail("That domain is already registered on Lens Academic.", 409);
    throw e;
  }
}

/** Looks the TXT records up. A lookup that fails is treated as "not found yet". */
export async function lookupTxt(domain: string): Promise<string[][]> {
  try {
    return await resolveTxt(domain);
  } catch {
    return [];
  }
}

export async function verifyDomainByDns(
  actor: Membership,
  domainId: string,
  lookup: (domain: string) => Promise<string[][]> = lookupTxt,
): Promise<Result<{ verified: boolean }>> {
  if (!can(actor, "manage_domains")) return fail("Not allowed.", 403);
  const d = await prisma.institutionDomain.findFirst({ where: { id: domainId, institutionId: actor.institution.id } });
  if (!d) return fail("Domain not found.", 404);
  if (d.verifiedAt) return { ok: true, verified: true };
  if (!dnsRecordsMatch(await lookup(d.domain), d.dnsToken)) return { ok: true, verified: false };
  await prisma.institutionDomain.update({ where: { id: d.id }, data: { verifiedAt: new Date(), method: "dns" } });
  return { ok: true, verified: true };
}

export async function setStudentDomain(actor: Membership, domainId: string, studentDomain: boolean): Promise<Result> {
  if (!can(actor, "manage_domains")) return fail("Not allowed.", 403);
  const res = await prisma.institutionDomain.updateMany({ where: { id: domainId, institutionId: actor.institution.id }, data: { studentDomain } });
  return res.count ? { ok: true } : fail("Domain not found.", 404);
}

/** Removes a domain; not the last verified one, which would stop everyone joining. Existing members stay. */
export async function removeDomain(actor: Membership, domainId: string): Promise<Result> {
  if (!can(actor, "manage_domains")) return fail("Not allowed.", 403);
  const d = await prisma.institutionDomain.findFirst({ where: { id: domainId, institutionId: actor.institution.id }, select: { id: true, verifiedAt: true } });
  if (!d) return fail("Domain not found.", 404);
  if (d.verifiedAt && (await prisma.institutionDomain.count({ where: { institutionId: actor.institution.id, verifiedAt: { not: null } } })) <= 1) {
    return fail("This is your only verified domain. Verify another one before removing it.", 409);
  }
  await prisma.institutionDomain.delete({ where: { id: d.id } });
  return { ok: true };
}

// ── Rules and profile (Institution Console) ────────────────────────────────────────────────────────────────────────

export async function updateRules(
  actor: Membership,
  rules: { studentsNeedApproval: boolean; staffNeedApproval: boolean; showOnPublicLens: boolean },
): Promise<Result> {
  if (!can(actor, "manage_rules")) return fail("Not allowed.", 403);
  await prisma.institution.update({
    where: { id: actor.institution.id },
    data: {
      studentsNeedApproval: !!rules.studentsNeedApproval,
      staffNeedApproval: !!rules.staffNeedApproval,
      showOnPublicLens: !!rules.showOnPublicLens,
    },
  });
  return { ok: true };
}

const httpsUrl = (raw: string): string | null => {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};

export async function updateProfile(actor: Membership, input: { about: string; logoUrl: string; website: string }): Promise<Result> {
  if (!can(actor, "manage_profile")) return fail("Not allowed.", 403);
  const about = input.about.trim().slice(0, 2000) || null;
  const logoUrl = input.logoUrl.trim() ? httpsUrl(input.logoUrl) : null;
  if (input.logoUrl.trim() && !logoUrl) return fail("The logo must be an https:// image address.");
  const website = httpsUrl(/^https?:\/\//i.test(input.website.trim()) ? input.website.trim() : `https://${input.website.trim()}`);
  if (!website) return fail("Enter the institution's website.");
  await prisma.institution.update({ where: { id: actor.institution.id }, data: { about, logoUrl, website } });
  return { ok: true };
}

// ── Affiliation badge ──────────────────────────────────────────────────────────────────────────────────────────────

export interface Affiliation {
  institutionName: string;
  institutionSlug: string;
  role: InstitutionRoleName;
}

/** The institution each account belongs to, for the affiliation badge (not for revoked ones). */
export async function affiliationsFor(userIds: string[]): Promise<Map<string, Affiliation>> {
  const ids = [...new Set(userIds)].filter(Boolean);
  const out = new Map<string, Affiliation>();
  if (!ids.length) return out;
  const rows = await prisma.institutionMember.findMany({
    where: { userId: { in: ids }, removedAt: null, pendingApproval: false, institution: { status: { in: ["active", "suspended"] } } },
    orderBy: { createdAt: "asc" },
    select: { userId: true, role: true, institution: { select: { name: true, slug: true } } },
  });
  for (const r of rows) {
    if (!out.has(r.userId)) out.set(r.userId, { institutionName: r.institution.name, institutionSlug: r.institution.slug, role: r.role });
  }
  return out;
}

export async function affiliationOf(userId: string): Promise<Affiliation | null> {
  return (await affiliationsFor([userId])).get(userId) ?? null;
}
