import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * A person's own data: download it (data export) and delete the account (Australian Privacy Act requests).
 *
 * Deleting does not remove the User row. Wallets, payouts and the revenue ledger must keep their owner for tax and
 * audit records, so the row is scrubbed instead: email, names and profile go, the portal link goes (the next portal
 * sign-in with that email starts a fresh account), and everything the person wrote for others is removed or taken
 * offline. `deletedAt` marks it, and auth.ts ends any session of a deleted account.
 */

/** The phrase the person types to confirm. */
export const DELETE_CONFIRMATION = "DELETE";

const EXPORT_CAP = 5000;

/** Everything Lens holds about the person, as one JSON-ready object. Big lists are capped at EXPORT_CAP rows each. */
export async function exportAccountData(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, username: true, displayName: true, role: true, isVerified: true, suspended: true, copyrightStrikes: true, notificationEmails: true, emailVerified: true, createdAt: true, updatedAt: true },
  });
  if (!user) return null;
  const mine = { where: { userId }, take: EXPORT_CAP } as const;
  const [
    profile,
    subscription,
    wallet,
    articles,
    comments,
    likes,
    bookmarks,
    following,
    followers,
    notifications,
    ledger,
    payouts,
    companies,
    institutions,
    papers,
    supervisionMessages,
    supervisionRequests,
  ] = await Promise.all([
    prisma.profile.findUnique({ where: { userId } }),
    prisma.subscription.findUnique({ where: { userId }, select: { plan: true, interval: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, updatedAt: true } }),
    prisma.wallet.findUnique({ where: { userId }, select: { balance: true, escrowHeld: true, currency: true, updatedAt: true } }),
    prisma.article.findMany({
      where: { OR: [{ authorId: userId }, { ownerId: userId }] },
      orderBy: { createdAt: "asc" },
      take: EXPORT_CAP,
      select: { id: true, title: true, slug: true, status: true, content: true, license: true, createdAt: true, updatedAt: true, publishedAt: true, authorId: true, ownerId: true },
    }),
    prisma.comment.findMany({ ...mine, orderBy: { createdAt: "asc" }, select: { id: true, articleId: true, text: true, createdAt: true } }),
    prisma.like.findMany({ ...mine, select: { articleId: true, createdAt: true } }),
    prisma.bookmark.findMany({ ...mine, select: { articleId: true, createdAt: true } }),
    prisma.follow.findMany({ where: { followerId: userId }, take: EXPORT_CAP, select: { followingId: true, createdAt: true, following: { select: { displayName: true } } } }),
    prisma.follow.count({ where: { followingId: userId } }),
    prisma.notification.findMany({ ...mine, orderBy: { createdAt: "desc" }, select: { type: true, text: true, read: true, createdAt: true } }),
    prisma.revenueLedger.findMany({ ...mine, orderBy: { createdAt: "asc" } }),
    prisma.payout.findMany({ ...mine, orderBy: { createdAt: "asc" }, select: { amount: true, currency: true, status: true, createdAt: true } }),
    prisma.orgMembership.findMany({ where: { userId }, select: { isAdmin: true, orgRole: true, org: { select: { name: true } } } }),
    prisma.institutionMember.findMany({
      where: { userId },
      select: { role: true, joinedVia: true, removedAt: true, createdAt: true, institution: { select: { name: true } }, department: { select: { name: true } } },
    }),
    prisma.researchPaper.findMany({ where: { ownerId: userId }, take: EXPORT_CAP, orderBy: { createdAt: "asc" } }),
    prisma.supervisionMessage.findMany({ where: { authorId: userId }, take: EXPORT_CAP, orderBy: { createdAt: "asc" }, select: { requestId: true, body: true, createdAt: true } }),
    prisma.supervisionRequest.findMany({
      where: { OR: [{ studentId: userId }, { lecturerId: userId }] },
      take: EXPORT_CAP,
      select: { id: true, topic: true, message: true, status: true, createdAt: true, answeredAt: true, endedAt: true, studentId: true },
    }),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    format: "lens_account_export_v1",
    note: `Lists are capped at ${EXPORT_CAP} rows each. Contact MYHitch for anything not included here.`,
    account: user,
    profile,
    subscription,
    wallet,
    articles,
    comments,
    likes,
    bookmarks,
    following: following.map((f) => ({ userId: f.followingId, name: f.following.displayName, since: f.createdAt })),
    followerCount: followers,
    notifications,
    revenueLedger: ledger,
    payouts,
    companies: companies.map((c) => ({ company: c.org.name, isAdmin: c.isAdmin, role: c.orgRole })),
    institutions: institutions.map((m) => ({ institution: m.institution.name, department: m.department?.name ?? null, role: m.role, joinedVia: m.joinedVia, since: m.createdAt, removedAt: m.removedAt })),
    researchPapers: papers,
    supervision: {
      requests: supervisionRequests.map(({ studentId, ...r }) => ({ ...r, side: studentId === userId ? "student" : "lecturer" })),
      messagesYouWrote: supervisionMessages,
    },
  };
}

/** Why the account can't be deleted yet, or null when it can. Each reason says what to do first. */
export async function deletionBlockers(userId: string): Promise<string[]> {
  const [user, wallet, pendingPayouts, subscription, ownedInstitutions, companyAdmin] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true, deletedAt: true } }),
    prisma.wallet.findUnique({ where: { userId }, select: { balance: true, escrowHeld: true } }),
    prisma.payout.count({ where: { userId, status: "pending" } }),
    prisma.subscription.findUnique({ where: { userId }, select: { plan: true, status: true, cancelAtPeriodEnd: true } }),
    prisma.institutionMember.count({ where: { userId, role: "owner", removedAt: null, institution: { status: { not: "revoked" } } } }),
    prisma.orgMembership.findMany({ where: { userId, isAdmin: true }, select: { orgId: true } }),
  ]);
  if (!user || user.deletedAt) return ["This account was already deleted."];
  const out: string[] = [];
  if (user.role === "editor" || user.role === "admin") out.push("MYHitch staff accounts are closed by an admin, not here.");
  if (wallet && (Number(wallet.balance) > 0 || Number(wallet.escrowHeld) > 0)) out.push("Your wallet still holds money. Withdraw it from the author dashboard first.");
  if (pendingPayouts > 0) out.push("A payout to you is still being processed. Try again once it has been paid.");
  if (subscription && subscription.plan !== "free" && (subscription.status === "active" || subscription.status === "past_due") && !subscription.cancelAtPeriodEnd)
    out.push("You have a paid plan. Cancel it from Billing first.");
  if (ownedInstitutions > 0) out.push("You own an institution on Lens Academic. Hand ownership to someone else first, or ask MYHitch to close it.");
  if (companyAdmin.length > 0) {
    const others = await prisma.orgMembership.count({ where: { orgId: { in: companyAdmin.map((m) => m.orgId) }, userId: { not: userId } } });
    if (others > 0) out.push("You run a company team with other members. Remove them, or make someone else the admin, first.");
  }
  return out;
}

/**
 * Deletes the account as described at the top of this file. Returns the blockers instead when there are any. Run
 * in one transaction, so a failure leaves the account as it was.
 */
export async function deleteAccount(userId: string): Promise<{ ok: true } | { ok: false; blockers: string[] }> {
  const blockers = await deletionBlockers(userId);
  if (blockers.length) return { ok: false, blockers };
  const now = new Date();
  const tag = userId.slice(-12);
  await prisma.$transaction(async (tx) => {
    // What they wrote for others, and what others see of them.
    await tx.comment.deleteMany({ where: { userId } });
    await tx.like.deleteMany({ where: { userId } });
    await tx.bookmark.deleteMany({ where: { userId } });
    await tx.follow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.emailOutbox.deleteMany({ where: { userId } });
    await tx.moderationFlag.deleteMany({ where: { reporterId: userId, resolved: false } });
    // Their articles go offline. One sold to someone else stays with its new owner.
    await tx.article.updateMany({
      where: { authorId: userId, OR: [{ ownerId: null }, { ownerId: userId }], status: { not: "archived" } },
      data: { status: "archived", scheduledAt: null },
    });
    await tx.researchPaper.deleteMany({ where: { ownerId: userId } });
    await tx.paperMember.deleteMany({ where: { userId } });
    // Supervision: waiting requests are withdrawn, running ones end. The chats' other side keeps their own copy.
    await tx.supervisionRequest.updateMany({ where: { OR: [{ studentId: userId }, { lecturerId: userId }], status: "pending" }, data: { status: "cancelled" } });
    await tx.supervisionRequest.updateMany({ where: { OR: [{ studentId: userId }, { lecturerId: userId }], status: "accepted" }, data: { status: "ended", endedAt: now } });
    // Memberships.
    await tx.orgMembership.deleteMany({ where: { userId } });
    await tx.institutionMember.updateMany({ where: { userId, removedAt: null }, data: { removedAt: now } });
    // The portal link: without it, signing in again starts a new, empty account.
    await tx.platformIdentity.deleteMany({ where: { userId } });
    await tx.profile.updateMany({
      where: { userId },
      data: { bio: null, expertise: [], portfolio: null, website: null, socials: Prisma.DbNull, avatarUrl: null, country: null, abn: null, orcidId: null, orcidVerifiedAt: null, portfolioPublic: false, education: null },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `deleted-${userId}@deleted.invalid`,
        username: `deleted_${tag}`,
        displayName: "Deleted user",
        passwordHash: null,
        emailVerified: null,
        notificationEmails: false,
        isVerified: false,
        deletedAt: now,
      },
    });
  });
  return { ok: true };
}
