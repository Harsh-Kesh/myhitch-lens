import "server-only";

import { createHash } from "node:crypto";

import { portalAccountsConfigured, requestPortalAccount } from "@/lib/portalAccounts";
import { prisma } from "@/lib/prisma";
import {
  acceptInvite,
  can,
  findMembership,
  institutionManagers,
  invitesForEmail,
  inviteMember,
  resolveMembership,
  sendInviteEmail,
  type InviteView,
  type Membership,
  type Result,
} from "@/lib/institutions";
import {
  classifyStudentEmail,
  domainsAbove,
  institutionOpen,
  isStudyLevel,
  matchDomain,
  parseEmailList,
  PLAN_LIMITS,
  type StudentEmailMatch,
} from "@/lib/institutionRules";

/**
 * Student sign-in: the email step before the MYHitch (Auth0) login, the first-sign-in welcome, and the Console's
 * side of it (approving students who joined by a student domain, bulk invites). Students never buy a plan: their
 * university's membership is their access.
 */

const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

async function notify(userIds: string[], text: string) {
  const ids = [...new Set(userIds)];
  if (ids.length) await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, type: "system", text })) });
}

// ── Before sign-in ─────────────────────────────────────────────────────────────────────────────────────────────────

/** What the email step shows for a typed email. Reads only verified domains; never accounts or invitations. */
export async function lookupStudentEmail(email: string): Promise<StudentEmailMatch> {
  const above = domainsAbove(email.slice(0, 320));
  if (!above.length) return classifyStudentEmail(email, []);
  const domains = await prisma.institutionDomain.findMany({
    where: { domain: { in: above }, verifiedAt: { not: null } },
    select: { domain: true, studentDomain: true, institution: { select: { name: true, slug: true, status: true, ssoConnection: true } } },
  });
  return classifyStudentEmail(email, domains);
}

/** The university a student sign-in link names (/auth/student?u=<slug>), when it is open. */
export async function universityForLink(slug: string): Promise<{ name: string; slug: string } | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const inst = await prisma.institution.findUnique({ where: { slug }, select: { name: true, slug: true, status: true } });
  return inst && institutionOpen(inst.status) ? { name: inst.name, slug: inst.slug } : null;
}

// ── After sign-in: where to land ───────────────────────────────────────────────────────────────────────────────────

/**
 * Whether a signed-in account belongs on the student pages (/student, which leads to the welcome when needed): a
 * student member, a student waiting for approval, an open student invitation, or a verified student email domain
 * (the student page joins them). Staff members and removed members are not. Reads only: never joins anyone.
 */
export async function isStudentAccount(userId: string): Promise<boolean> {
  const m = await findMembership(userId);
  if (m) return m.role === "student";
  const pending = await prisma.institutionMember.findFirst({
    where: { userId, pendingApproval: true, removedAt: null, institution: { status: { not: "revoked" } } },
    select: { id: true },
  });
  if (pending) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return false;
  if ((await invitesForEmail(user.email)).some((i) => i.role === "student")) return true;
  const removed = await prisma.institutionMember.findFirst({ where: { userId, removedAt: { not: null } }, select: { id: true } });
  if (removed) return false;
  if ((await lookupStudentEmail(user.email)).kind !== "student") return false;
  // A student domain whose university has no places left can't join them, so they aren't sent to the student pages
  // (which would send them back here).
  return !(await fullStudentDomain(user.email));
}

/**
 * The university whose verified student domain this email is on, when that university is open but its plan has no
 * member places left (autoJoin then can't add the student).
 */
async function fullStudentDomain(email: string): Promise<{ name: string } | null> {
  const above = domainsAbove(email);
  if (!above.length) return null;
  const domains = await prisma.institutionDomain.findMany({
    where: { domain: { in: above }, verifiedAt: { not: null }, institution: { status: "active" } },
    select: { domain: true, studentDomain: true, institutionId: true, institution: { select: { name: true, plan: true } } },
  });
  const match = matchDomain(email, domains);
  if (!match?.studentDomain) return null;
  const limit = PLAN_LIMITS[match.institution.plan].members;
  if (limit === null) return null;
  const used = await prisma.institutionMember.count({ where: { institutionId: match.institutionId, removedAt: null } });
  return used >= limit ? { name: match.institution.name } : null;
}

// ── After sign-in: the welcome ─────────────────────────────────────────────────────────────────────────────────────

export type WelcomeState =
  /** A student who still has to finish the welcome. */
  | { kind: "welcome"; institution: { name: string }; departments: { id: string; name: string }[]; departmentId: string | null; displayName: string; inviteId: null }
  /** An open student invitation: finishing the welcome joins the university. */
  | { kind: "invited"; institution: { name: string }; departments: { id: string; name: string }[]; departmentId: string | null; displayName: string; inviteId: string }
  /** Joined by a student domain; the university approves new students first. */
  | { kind: "waiting"; institution: { name: string } }
  /** A student who already finished the welcome. */
  | { kind: "done" }
  /** A member who isn't a student (staff and the rest use their own dashboards). */
  | { kind: "not_student" }
  /** A student of a university that is suspended or not set up yet: the Student Dashboard is closed for now. */
  | { kind: "closed"; institution: { name: string } }
  /** On a student domain, but the university's plan has no places left. */
  | { kind: "full"; institution: { name: string } }
  /** No university for this account. */
  | { kind: "none"; email: string };

async function departmentsOf(institutionId: string) {
  return prisma.department.findMany({ where: { institutionId }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 300 });
}

/** Where a signed-in account stands with student sign-in (joining by domain first, as everywhere). */
export async function welcomeStateFor(userId: string): Promise<WelcomeState> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, displayName: true } });
  if (!user) return { kind: "none", email: "" };
  const m = await resolveMembership(userId);
  if (m) {
    if (m.role !== "student") return { kind: "not_student" };
    if (!institutionOpen(m.institution.status)) return { kind: "closed", institution: { name: m.institution.name } };
    const row = await prisma.institutionMember.findUnique({ where: { id: m.memberId }, select: { studentOnboardedAt: true } });
    if (row?.studentOnboardedAt) return { kind: "done" };
    return {
      kind: "welcome",
      institution: { name: m.institution.name },
      departments: await departmentsOf(m.institution.id),
      departmentId: m.departmentId,
      displayName: user.displayName,
      inviteId: null,
    };
  }
  const pending = await prisma.institutionMember.findFirst({
    where: { userId, pendingApproval: true, removedAt: null, institution: { status: { not: "revoked" } } },
    select: { institution: { select: { name: true } } },
  });
  if (pending) return { kind: "waiting", institution: { name: pending.institution.name } };

  const invite: InviteView | undefined = (await invitesForEmail(user.email)).find((i) => i.role === "student");
  if (invite) {
    const inv = await prisma.institutionInvite.findUnique({ where: { id: invite.id }, select: { departmentId: true } });
    return {
      kind: "invited",
      institution: { name: invite.institutionName },
      departments: await departmentsOf(invite.institutionId),
      departmentId: inv?.departmentId ?? null,
      displayName: user.displayName,
      inviteId: invite.id,
    };
  }
  const full = await fullStudentDomain(user.email);
  if (full) return { kind: "full", institution: full };
  return { kind: "none", email: user.email };
}

/** Finish the welcome: join through the invitation when there is one, then the name, school and level of study. */
export async function completeWelcome(
  userId: string,
  input: { displayName: string; departmentId: string | null; studyLevel: string | null; agreed: boolean; inviteId: string | null },
): Promise<Result> {
  const displayName = input.displayName.replace(/\s+/g, " ").trim();
  if (displayName.length < 2 || displayName.length > 80) return fail("Enter your name (2 to 80 characters).");
  if (!input.agreed) return fail("Confirm you've read your university's rules on integrity and AI.");
  if (input.studyLevel && !isStudyLevel(input.studyLevel)) return fail("Choose a level of study from the list.");

  if (input.inviteId) {
    const invite = await prisma.institutionInvite.findUnique({ where: { id: input.inviteId }, select: { role: true } });
    if (!invite || invite.role !== "student") return fail("Invitation not found.", 404);
    const accepted = await acceptInvite(userId, input.inviteId);
    if (!accepted.ok) return accepted;
  }

  const m = await findMembership(userId);
  if (!m || m.role !== "student") return fail("You're not a student of a university on Lens Academic.", 403);
  if (input.departmentId) {
    const dept = await prisma.department.findFirst({ where: { id: input.departmentId, institutionId: m.institution.id }, select: { id: true } });
    if (!dept) return fail("Choose one of your university's schools.");
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { displayName } }),
    prisma.institutionMember.update({
      where: { id: m.memberId },
      data: {
        studentOnboardedAt: new Date(),
        studyLevel: input.studyLevel || null,
        ...(input.departmentId ? { departmentId: input.departmentId } : {}),
      },
    }),
  ]);
  return { ok: true };
}

// ── Console › Students ─────────────────────────────────────────────────────────────────────────────────────────────

export interface PendingStudent {
  memberId: string;
  displayName: string;
  email: string;
  since: string;
}

export async function listPendingStudents(institutionId: string): Promise<PendingStudent[]> {
  const rows = await prisma.institutionMember.findMany({
    where: { institutionId, pendingApproval: true, removedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, createdAt: true, user: { select: { displayName: true, email: true } } },
    take: 500,
  });
  return rows.map((r) => ({ memberId: r.id, displayName: r.user.displayName, email: r.user.email, since: r.createdAt.toISOString() }));
}

/**
 * Decides one waiting student, once: the database changes the row only while it is still waiting, so when several
 * staff press at the same moment one of them decides and the others get null (and the student gets one notification).
 */
async function decidePending(actor: Membership, memberId: string, data: { pendingApproval: false; removedAt?: Date }): Promise<{ userId: string } | null> {
  const [decided] = await prisma.institutionMember.updateManyAndReturn({
    where: { id: memberId, institutionId: actor.institution.id, pendingApproval: true, removedAt: null },
    data,
    select: { userId: true },
  });
  return decided ?? null;
}

export async function approveStudent(actor: Membership, memberId: string): Promise<Result> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  const target = await decidePending(actor, memberId, { pendingApproval: false });
  if (!target) return fail("That student isn't waiting for approval.", 404);
  await notify([target.userId], `${actor.institution.name} approved you. Your Student Dashboard is ready.`);
  return { ok: true };
}

/** Declining removes them: joining by the domain won't add them again (an invitation still can). */
export async function declineStudent(actor: Membership, memberId: string): Promise<Result> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  const target = await decidePending(actor, memberId, { pendingApproval: false, removedAt: new Date() });
  if (!target) return fail("That student isn't waiting for approval.", 404);
  await notify([target.userId], `${actor.institution.name} didn't approve your request to join as a student. Ask your university if you think this is wrong.`);
  return { ok: true };
}

export async function setStudentJoinApproval(actor: Membership, on: boolean): Promise<Result> {
  if (!can(actor, "manage_rules")) return fail("Not allowed.", 403);
  await prisma.institution.update({ where: { id: actor.institution.id }, data: { studentsJoinNeedApproval: !!on } });
  return { ok: true };
}

export interface BulkInviteResult {
  sent: number;
  skipped: { email: string; reason: string }[];
  invalid: string[];
  extra: number;
}

/** Invite many students at once (pasted or from a CSV). Each address goes through the same checks as one invite. */
export async function inviteStudents(actor: Membership, text: string, departmentId: string | null): Promise<Result<BulkInviteResult>> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  const { emails, invalid, extra } = parseEmailList(text, 200);
  if (!emails.length) return fail(invalid.length ? "None of those look like email addresses." : "Add at least one email address.");
  let sent = 0;
  const skipped: { email: string; reason: string }[] = [];
  for (const email of emails) {
    const r = await inviteMember(actor, { email, role: "student", departmentId });
    if (r.ok) sent++;
    else {
      skipped.push({ email, reason: r.error });
      // Out of places: the rest would fail the same way.
      if (r.status === 409 && /plan includes/.test(r.error)) {
        for (const rest of emails.slice(emails.indexOf(email) + 1)) skipped.push({ email: rest, reason: r.error });
        break;
      }
    }
  }
  if (sent) {
    const managers = (await institutionManagers(actor.institution.id)).filter((id) => id !== actor.userId);
    await notify(managers, `${sent} student invitation${sent === 1 ? "" : "s"} sent for ${actor.institution.name}.`);
  }
  return { ok: true, sent, skipped: skipped.slice(0, 200), invalid, extra };
}

export interface CreateAccountsResult {
  /** A "Set your password" email went out (a new account, or one never used). */
  emailed: number;
  /** Already had a MYHitch login: only Lens's invitation was made. */
  existing: number;
  /** Invited, but the portal didn't make the account: they can still sign up themselves as a student. */
  notCreated: { email: string; reason: string }[];
  skipped: { email: string; reason: string }[];
  invalid: string[];
  extra: number;
}

type AccountRequester = typeof requestPortalAccount;

/**
 * A university creates its students' accounts (Console › Students). Each address gets a student invitation, exactly
 * as `inviteStudents` (same checks, same places), and then the portal creates the MYHitch account with no password and
 * emails a "Set your password" link (lib/portalAccounts.ts). An address that already has an open invitation is sent
 * the link again. The university never chooses or sees a password. `request` is a test seam.
 */
export async function createStudentAccounts(
  actor: Membership,
  text: string,
  departmentId: string | null,
  request: AccountRequester = requestPortalAccount,
): Promise<Result<CreateAccountsResult>> {
  if (!can(actor, "manage_members")) return fail("Not allowed.", 403);
  if (request === requestPortalAccount && !portalAccountsConfigured()) {
    return fail("Creating accounts isn't turned on yet. Send invitations instead.", 503);
  }
  const { emails, invalid, extra } = parseEmailList(text, 200);
  if (!emails.length) return fail(invalid.length ? "None of those look like email addresses." : "Add at least one email address.");

  // The link in the email must be Lens's own address; without it the portal refuses every request.
  const lensOrigin = (process.env.AUTH_URL || "").replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/.test(lensOrigin)) return fail("Creating accounts isn't set up on this server yet. Send invitations instead.", 503);
  const signInUrl = `${lensOrigin}/auth/student?u=${encodeURIComponent(actor.institution.slug)}`;
  const day = new Date().toISOString().slice(0, 10); // a second try on another day really re-sends
  const out: CreateAccountsResult = { emailed: 0, existing: 0, notCreated: [], skipped: [], invalid, extra };
  let invited = 0;
  let portalDown: string | null = null;

  for (const email of emails) {
    // The portal's "Set your password" email is the invitation for a new account; Lens emails its own invitation only
    // when the portal doesn't send one (they already had a login, or the account wasn't made).
    const inv = await inviteMember(actor, { email, role: "student", departmentId }, { sendEmail: false });
    if (!inv.ok) {
      const alreadyInvited = inv.status === 409 && /open invitation/.test(inv.error);
      if (!alreadyInvited) {
        out.skipped.push({ email, reason: inv.error });
        if (inv.status === 409 && /plan includes/.test(inv.error)) {
          for (const rest of emails.slice(emails.indexOf(email) + 1)) out.skipped.push({ email: rest, reason: inv.error });
          break;
        }
        continue;
      }
    } else invited++;

    // The portal is down or busy: keep the invitations, stop asking (each try would wait for the same timeout).
    if (portalDown) {
      out.notCreated.push({ email, reason: portalDown });
      await sendInviteEmail(actor, { email, role: "student" });
      continue;
    }
    const r = await request(
      { email, flow: "student", organisation: { name: actor.institution.name, slug: actor.institution.slug }, sign_in_url: signInUrl },
      { idempotencyKey: createHash("sha256").update(`${actor.institution.id}:${email}:${day}`).digest("hex") },
    );
    if (r.ok) {
      if (r.status === "exists") {
        out.existing++;
        await sendInviteEmail(actor, { email, role: "student" });
      } else out.emailed++;
    } else {
      const reason = r.code === "invalid_request" ? r.message : "MYHitch couldn't create the account just now.";
      out.notCreated.push({ email, reason });
      await sendInviteEmail(actor, { email, role: "student" });
      if (r.code === "unavailable" || r.code === "rate_limited" || r.code === "unauthorized") portalDown = reason;
    }
  }

  if (invited) {
    const managers = (await institutionManagers(actor.institution.id)).filter((id) => id !== actor.userId);
    await notify(managers, `${invited} student account${invited === 1 ? "" : "s"} requested for ${actor.institution.name}.`);
  }
  out.skipped = out.skipped.slice(0, 200);
  return { ok: true, ...out };
}

/** Whether a student finished the first-sign-in welcome. */
export async function studentOnboarded(memberId: string): Promise<boolean> {
  const row = await prisma.institutionMember.findUnique({ where: { id: memberId }, select: { studentOnboardedAt: true } });
  return !!row?.studentOnboardedAt;
}
