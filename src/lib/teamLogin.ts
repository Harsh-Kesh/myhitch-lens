import "server-only";

import bcrypt from "bcryptjs";

import { Prisma } from "@/generated/prisma/client";
import { roleForAccess } from "@/lib/companyArticles";
import { lensOrigin, queueEmail } from "@/lib/email/outbox";
import { emailConfigured } from "@/lib/email/resend";
import { renderTeamLoginEmail } from "@/lib/email/templates";
import { uniqueUsername } from "@/lib/portalSignIn";
import { prisma } from "@/lib/prisma";
import {
  cleanToken,
  hashToken,
  LOCK_MINUTES,
  MAX_FAILED_SIGNINS,
  MAX_RESETS_PER_HOUR,
  newToken,
  normaliseEmail,
  passwordProblem,
  RESET_LINK_MINUTES,
  SETUP_LINK_DAYS,
  setPasswordPath,
} from "@/lib/teamLoginRules";

/**
 * A company team member's own Lens login: email and a password they choose, at /team-login, without the MYHitch
 * portal. Owners keep signing in through MYHitch; this is for the people they add to their team.
 *
 * - The owner invites an email (OrgInvite, with the pages they may use). Lens emails a one-time link (7 days); the
 *   owner can also copy a fresh link from the Company Dashboard. Setting the password makes the account and joins it
 *   to the company.
 * - Forgot password: a one-time link (1 hour) by email, only for an existing team login.
 * - Only hashes of the links are stored; passwords are bcrypt hashes. Wrong passwords are counted per email and pause
 *   sign-in for that email for a while (TeamLoginAttempt).
 */

const BCRYPT_ROUNDS = 12;
/** Compared against when the email isn't a team login, so a wrong email takes as long as a wrong password. */
let dummyHash: Promise<string> | null = null;
const dummy = () => (dummyHash ??= bcrypt.hash(newToken(), BCRYPT_ROUNDS));

export type TeamResult<T = object> = { error: string } | ({ ok: true } & T);

/** The team login of [email]: a company member (not its owner) who has set a Lens password. */
async function teamAccount(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      displayName: true,
      role: true,
      suspended: true,
      passwordHash: true,
      memberships: { select: { isAdmin: true, org: { select: { name: true } } }, take: 1 },
    },
  });
  const membership = user?.memberships[0];
  if (!user || !membership || membership.isAdmin || user.role !== "corporate" || !user.passwordHash) return null;
  return { ...user, passwordHash: user.passwordHash, company: membership.org.name };
}

// ── Links ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A new setup link for a pending invitation; earlier unused ones stop working. Returns the path with the token. */
async function issueSetupLink(inviteId: string): Promise<{ path: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SETUP_LINK_DAYS * 24 * 60 * 60_000);
  await prisma.$transaction([
    prisma.teamLoginToken.deleteMany({ where: { inviteId, usedAt: null } }),
    prisma.teamLoginToken.create({ data: { tokenHash: hashToken(token), purpose: "setup", inviteId, expiresAt } }),
  ]);
  return { path: setPasswordPath(token), expiresAt };
}

async function queueTeamEmail(input: { to: string; purpose: "setup" | "reset"; company: string; invitedBy: string | null; path: string; expiresAt: Date }): Promise<boolean> {
  const origin = lensOrigin();
  if (!origin || !emailConfigured()) return false;
  try {
    const rendered = renderTeamLoginEmail({ ...input, origin, url: `${origin}${input.path}` });
    await queueEmail({ to: input.to, kind: `team_${input.purpose}`, ...rendered });
    return true;
  } catch (e) {
    console.error("[team-login] couldn't queue an email", { error: e instanceof Error ? e.name : "unknown" });
    return false;
  }
}

/**
 * Send (or send again) the set-password link of a pending invitation of [orgId]. Returns the full link too, for the
 * owner to copy, and whether the email was queued (it isn't when email isn't set up on this server).
 */
export async function sendSetupLink(orgId: string, inviteId: string, invitedBy: string | null): Promise<TeamResult<{ link: string; emailed: boolean }>> {
  const invite = await prisma.orgInvite.findFirst({
    where: { id: inviteId, orgId, acceptedAt: null },
    select: { id: true, email: true, org: { select: { name: true } } },
  });
  if (!invite) return { error: "That invitation no longer exists." };
  const { path, expiresAt } = await issueSetupLink(invite.id);
  const emailed = await queueTeamEmail({ to: invite.email, purpose: "setup", company: invite.org.name, invitedBy, path, expiresAt });
  return { ok: true, link: `${lensOrigin() ?? ""}${path}`, emailed };
}

/** Owner: email a team member a link to choose a new password (they must already have a team login). */
export async function sendResetLinkTo(orgId: string, userId: string): Promise<TeamResult<{ emailed: boolean; link: string }>> {
  const member = await prisma.orgMembership.findUnique({
    where: { orgId_userId: { orgId, userId } },
    select: { isAdmin: true, user: { select: { email: true } } },
  });
  if (!member || member.isAdmin) return { error: "That person isn't on your team." };
  const account = await teamAccount(member.user.email);
  if (!account) return { error: "This team member signs in with MYHitch, not a Lens team password." };
  const sent = await issueReset(account.id, account.email, account.company);
  if (!sent) return { error: "A few reset links were sent in the last hour. Try again later." };
  return { ok: true, ...sent };
}

async function issueReset(userId: string, email: string, company: string): Promise<{ emailed: boolean; link: string } | null> {
  const recent = await prisma.teamLoginToken.count({ where: { userId, purpose: "reset", createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } });
  if (recent >= MAX_RESETS_PER_HOUR) return null;
  const token = newToken();
  const expiresAt = new Date(Date.now() + RESET_LINK_MINUTES * 60_000);
  await prisma.$transaction([
    prisma.teamLoginToken.deleteMany({ where: { userId, purpose: "reset", usedAt: null } }),
    prisma.teamLoginToken.create({ data: { tokenHash: hashToken(token), purpose: "reset", userId, expiresAt } }),
  ]);
  const path = setPasswordPath(token);
  const emailed = await queueTeamEmail({ to: email, purpose: "reset", company, invitedBy: null, path, expiresAt });
  return { emailed, link: `${lensOrigin() ?? ""}${path}` };
}

/**
 * "Forgot password": email a reset link if [rawEmail] is a team login. Always answers the same way, so the form
 * doesn't tell anyone which emails have an account.
 */
export async function requestPasswordReset(rawEmail: unknown): Promise<void> {
  const email = normaliseEmail(rawEmail);
  if (!email) return;
  const account = await teamAccount(email);
  if (!account || account.suspended) return;
  await issueReset(account.id, account.email, account.company);
}

// ── Using a link ──────────────────────────────────────────────────────────────────────────────────────────────────

export type LinkInfo =
  | { purpose: "setup"; email: string; displayName: string; company: string }
  | { purpose: "reset"; email: string; displayName: string; company: string };

async function liveToken(rawToken: unknown) {
  const token = cleanToken(rawToken);
  if (!token) return null;
  const row = await prisma.teamLoginToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      purpose: true,
      usedAt: true,
      expiresAt: true,
      invite: {
        select: {
          id: true,
          orgId: true,
          email: true,
          displayName: true,
          acceptedAt: true,
          canWrite: true,
          canReview: true,
          canMagazine: true,
          canAnalytics: true,
          org: { select: { name: true } },
        },
      },
      user: { select: { id: true, email: true, displayName: true } },
    },
  });
  if (!row || row.usedAt || row.expiresAt <= new Date()) return null;
  if (row.purpose === "setup" && (!row.invite || row.invite.acceptedAt)) return null;
  if (row.purpose === "reset" && !row.user) return null;
  return row;
}

/** What the set-password page shows for a link, or null when the link is wrong, used or out of date. */
export async function readLink(rawToken: unknown): Promise<LinkInfo | null> {
  const row = await liveToken(rawToken);
  if (!row) return null;
  if (row.purpose === "setup" && row.invite) {
    return { purpose: "setup", email: row.invite.email, displayName: row.invite.displayName, company: row.invite.org.name };
  }
  if (row.user) {
    const account = await teamAccount(row.user.email);
    if (!account) return null;
    return { purpose: "reset", email: account.email, displayName: account.displayName, company: account.company };
  }
  return null;
}

/**
 * Set the password with a link. A setup link makes the account (or takes over a reader account with that email that
 * isn't in a company) and joins it to the company with the access the owner chose; a reset link changes the password.
 * Returns the email, to sign them in straight away.
 */
export async function applyPasswordLink(rawToken: unknown, password: unknown): Promise<TeamResult<{ email: string }>> {
  const row = await liveToken(rawToken);
  if (!row) return { error: "This link has expired or was already used. Ask for a new one." };
  const email = row.purpose === "setup" ? row.invite!.email : row.user!.email;
  if (typeof password !== "string") return { error: "Choose a password." };
  const problem = passwordProblem(password, email);
  if (problem) return { error: problem };
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const now = new Date();

  // Claim the link first, so it can only ever be used once even if submitted twice at the same moment.
  const claimed = await prisma.teamLoginToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (claimed.count !== 1) return { error: "This link has expired or was already used. Ask for a new one." };

  if (row.purpose === "reset") {
    const account = await teamAccount(email);
    if (!account) return { error: "This team login no longer exists." };
    await prisma.$transaction([
      prisma.user.update({ where: { id: account.id }, data: { passwordHash } }),
      // Any other reset link stops working, and the failed sign-ins are forgotten.
      prisma.teamLoginToken.deleteMany({ where: { userId: account.id, usedAt: null } }),
      prisma.teamLoginAttempt.deleteMany({ where: { email } }),
    ]);
    return { ok: true, email };
  }

  const invite = row.invite!;
  const access = { canWrite: invite.canWrite, canReview: invite.canReview, canMagazine: invite.canMagazine, canAnalytics: invite.canAnalytics };
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true, memberships: { select: { id: true }, take: 1 } } });
  if (existing && (existing.memberships.length > 0 || (existing.role !== "reader" && existing.role !== "corporate"))) {
    return { error: "This email already has a Lens account. Sign in with MYHitch instead, or ask the company owner." };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const accepted = await tx.orgInvite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: now } });
      if (accepted.count !== 1) throw new Error("invite-gone");
      const userId = existing
        ? (
            await tx.user.update({
              where: { id: existing.id },
              data: { role: "corporate", passwordHash, emailVerified: now },
              select: { id: true },
            })
          ).id
        : (
            await tx.user.create({
              data: {
                email,
                username: await uniqueUsername(email, invite.displayName),
                displayName: invite.displayName,
                role: "corporate",
                passwordHash,
                // They opened the link sent to this address.
                emailVerified: now,
                profile: { create: {} },
                wallet: { create: {} },
                rank: { create: {} },
              },
              select: { id: true },
            })
          ).id;
      await tx.orgMembership.create({ data: { orgId: invite.orgId, userId, isAdmin: false, orgRole: roleForAccess(access), ...access } });
    });
  } catch (error) {
    if ((error instanceof Error && error.message === "invite-gone") || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return { error: "This invitation was already used. Sign in instead." };
    }
    throw error;
  }
  return { ok: true, email };
}

// ── Signing in ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Whether sign-in is paused for this email after too many wrong passwords. */
export async function signInPaused(email: string): Promise<boolean> {
  const since = new Date(Date.now() - LOCK_MINUTES * 60_000);
  return (await prisma.teamLoginAttempt.count({ where: { email, createdAt: { gte: since } } })) >= MAX_FAILED_SIGNINS;
}

/** The account for a team sign-in, or null (wrong email or password, paused, suspended). */
export async function verifyTeamLogin(rawEmail: unknown, rawPassword: unknown): Promise<{ id: string; name: string; email: string } | null> {
  const email = normaliseEmail(rawEmail);
  const password = typeof rawPassword === "string" ? rawPassword : "";
  if (!email || !password || password.length > 200) return null;
  if (await signInPaused(email)) return null;

  const account = await teamAccount(email);
  const ok = await bcrypt.compare(password, account?.passwordHash ?? (await dummy()));
  if (!account || !ok || account.suspended) {
    await prisma.$transaction([
      prisma.teamLoginAttempt.create({ data: { email } }),
      prisma.teamLoginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60_000) } } }),
    ]);
    return null;
  }
  await prisma.teamLoginAttempt.deleteMany({ where: { email } });
  return { id: account.id, name: account.displayName, email: account.email };
}

/** Whether [userId] signs in with a Lens team password (so signing out returns them to /team-login, not MYHitch). */
export async function usesTeamLogin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, platformIdentity: { select: { id: true } } } });
  if (!user || user.platformIdentity) return false;
  return !!(await teamAccount(user.email));
}
