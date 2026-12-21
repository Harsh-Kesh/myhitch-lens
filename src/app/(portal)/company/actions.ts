"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import { prisma } from "@/lib/prisma";
import { BillingError, setExtraSeats } from "@/lib/billing";
import {
  companyArticleWhere,
  companyCan,
  ownArticleError,
  parseAccess,
  submissionAllowanceError,
  type CompanyAbility,
  type CompanyAccess,
} from "@/lib/companyArticles";
import {
  inviteToCompany,
  pendingInvites,
  removeCompanyMember,
  resolveLegalEntity,
  revokeCompanyInvite,
  setMemberAccess,
} from "@/lib/companyTeam";
import { sendResetLinkTo, sendSetupLink } from "@/lib/teamLogin";
import { getOrgSeatCapacity } from "@/lib/entitlements";
import { mintProvenance } from "@/lib/provenance";
import type { OrgRole } from "@/generated/prisma/client";

export type ActionResult = { error: string } | { ok: true };

/**
 * Company sub-accounts all share the platform's "corporate" User.role — never
 * "author"/"editor" — so they're automatically excluded from every existing
 * author/editor-gated route (submit, editorial queue, trust & safety,
 * analytics, etc). A company's owner can also be an author or reader (set up
 * from their own Lens Business plan or through the MYHitch hub), who keeps
 * their own account as it is. Lens staff are never company members. What a
 * member can actually do is determined entirely by their OrgMembership
 * (owner/editor/author), checked here with the rules shared with the MYHitch
 * app (src/lib/companyArticles.ts): authors write, editors review, the owner
 * does both, and nobody reviews their own. Company articles carry the orgId,
 * so the platform's editorial queue never sees them (notCompanyArticle).
 */
async function requireMembership() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || role === "editor" || role === "admin") throw new Error("Not authorized");
  const membership = await prisma.orgMembership.findFirst({
    where: { userId: session.user.id },
    include: { org: true },
  });
  if (!membership) throw new Error("No company account found for this user.");
  return { user: session.user, membership };
}

async function requireOwner() {
  const ctx = await requireMembership();
  if (!ctx.membership.isAdmin) throw new Error("Only the company owner can do this.");
  if (await isSuspended(ctx.user.id)) throw new Error(SUSPENDED_MESSAGE);
  return ctx;
}

async function requireAbility(ability: CompanyAbility) {
  const ctx = await requireMembership();
  if (!companyCan(ctx.membership, ability)) throw new Error("Not authorized for this action.");
  if (await isSuspended(ctx.user.id)) throw new Error(SUSPENDED_MESSAGE);
  return ctx;
}

export interface CompanyMember extends CompanyAccess {
  id: string;
  username: string;
  displayName: string;
  orgRole: OrgRole;
  isAdmin: boolean;
  createdAt: string;
  /** Signs in with a Lens team password (not MYHitch): the owner can send them a reset link. */
  teamLogin: boolean;
}

export interface CompanyOverview {
  orgId: string;
  orgName: string;
  abn: string | null;
  /** True when name/ABN were read live from the MYHitch Business portal (the source of truth). */
  fromPortal: boolean;
  /** Seats the company's plan covers (0 when the owner is not on Lens Business). */
  seats: number;
  /** Lens Business plan details for the seat controls. */
  plan: { onBusiness: boolean; includedSeats: number; extraSeats: number; interval: "month" | "year" | null };
  myRole: OrgRole;
  isOwner: boolean;
  /** What the viewer may use here (the owner gives each member their pages). */
  can: { write: boolean; review: boolean; magazine: boolean; analytics: boolean };
  members: CompanyMember[];
  /** Owner-only: invitations not yet accepted. Empty for everyone else. */
  invites: CompanyInvite[];
}

export interface CompanyInvite extends CompanyAccess {
  id: string;
  email: string;
  displayName: string;
  orgRole: OrgRole;
  createdAt: string;
}

/** Everything the company dashboard needs, branched by the viewer's own role. */
export async function getCompanyOverview(): Promise<CompanyOverview> {
  const { user, membership } = await requireMembership();
  const legal = membership.isAdmin
    ? await resolveLegalEntity(user.id, membership.org)
    : { name: membership.org.name, abn: membership.org.abn, fromPortal: false };

  const members = await prisma.orgMembership.findMany({
    where: { orgId: membership.orgId },
    orderBy: { id: "asc" },
    include: { user: { select: { username: true, displayName: true, createdAt: true, passwordHash: true, platformIdentity: { select: { id: true } } } } },
  });
  const capacity = await getOrgSeatCapacity(membership.orgId);
  const ownerSub = membership.isAdmin
    ? await prisma.subscription.findUnique({ where: { userId: user.id }, select: { interval: true } })
    : null;
  const interval = capacity.onBusiness ? (ownerSub?.interval ?? null) : null;
  const invites = membership.isAdmin ? await pendingInvites(membership.orgId) : [];

  return {
    orgId: membership.orgId,
    orgName: legal.name,
    abn: legal.abn,
    fromPortal: legal.fromPortal,
    seats: capacity.total,
    plan: { onBusiness: capacity.onBusiness, includedSeats: capacity.included, extraSeats: capacity.extra, interval },
    myRole: membership.orgRole,
    isOwner: membership.isAdmin,
    can: {
      write: companyCan(membership, "write"),
      review: companyCan(membership, "review"),
      magazine: companyCan(membership, "magazine"),
      analytics: companyCan(membership, "analytics"),
    },
    members: members.map((m) => ({
      id: m.userId,
      username: m.user.username,
      displayName: m.user.displayName,
      orgRole: m.orgRole,
      isAdmin: m.isAdmin,
      createdAt: m.user.createdAt.toISOString(),
      canWrite: m.canWrite,
      canReview: m.canReview,
      canMagazine: m.canMagazine,
      canAnalytics: m.canAnalytics,
      teamLogin: !m.isAdmin && !!m.user.passwordHash && !m.user.platformIdentity,
    })),
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      displayName: i.displayName,
      orgRole: i.orgRole,
      createdAt: i.createdAt.toISOString(),
      canWrite: i.canWrite,
      canReview: i.canReview,
      canMagazine: i.canMagazine,
      canAnalytics: i.canAnalytics,
    })),
  };
}

/** A one-time set-password link: the owner can copy it, and whether Lens emailed it too. */
export type LinkResult = { error: string } | { ok: true; link: string; emailed: boolean };

/**
 * Owner-only: add someone to the team with the pages they may use. Lens emails
 * them a one-time link to set their own password (lib/teamLogin.ts); the link
 * also comes back for the owner to copy. The rules live in
 * src/lib/companyTeam.ts, shared with the MYHitch app.
 */
export async function inviteSubAccount(input: { email: string; displayName: string; access: unknown }): Promise<LinkResult> {
  const { membership, user } = await requireOwner();
  const result = await inviteToCompany(
    { userId: user.id, orgId: membership.orgId },
    { email: String(input?.email ?? ""), displayName: String(input?.displayName ?? ""), access: parseAccess(input?.access) },
  );
  if ("error" in result) return { error: result.error };
  const sent = await sendSetupLink(membership.orgId, result.id, user.name ?? null);
  revalidatePath("/company");
  return "error" in sent ? sent : { ok: true, link: sent.link, emailed: sent.emailed };
}

/** Owner-only: a new set-password link for a pending invitation (the old one stops working), emailed and to copy. */
export async function resendInviteLink(inviteId: string): Promise<LinkResult> {
  const { membership, user } = await requireOwner();
  const sent = await sendSetupLink(membership.orgId, String(inviteId), user.name ?? null);
  return "error" in sent ? sent : { ok: true, link: sent.link, emailed: sent.emailed };
}

/** Owner-only: email a team member a link to choose a new password. */
export async function sendMemberPasswordReset(userId: string): Promise<LinkResult> {
  const { membership } = await requireOwner();
  const sent = await sendResetLinkTo(membership.orgId, String(userId));
  return "error" in sent ? sent : { ok: true, link: sent.link, emailed: sent.emailed };
}

/** Owner-only: which pages a team member may use. */
export async function updateMemberAccess(userId: string, access: unknown): Promise<ActionResult> {
  const { membership } = await requireOwner();
  const result = await setMemberAccess(membership.orgId, String(userId), parseAccess(access));
  if ("error" in result) return { error: result.error };
  revalidatePath("/company");
  return { ok: true };
}

/** Owner-only: cancel a pending invitation. */
export async function revokeInvite(inviteId: string): Promise<ActionResult> {
  const { membership } = await requireOwner();
  const result = await revokeCompanyInvite(membership.orgId, inviteId);
  if ("error" in result) return { error: result.error };
  revalidatePath("/company");
  return { ok: true };
}

/** Owner-only: revoke a sub-account's company access (the User itself is kept, not deleted). */
export async function removeSubAccount(userId: string): Promise<ActionResult> {
  const { membership, user } = await requireOwner();
  if (userId === user.id) return { error: "You can't remove yourself." };

  const target = await prisma.orgMembership.findUnique({
    where: { orgId_userId: { orgId: membership.orgId, userId } },
  });
  if (!target) return { error: "That member isn't part of your company." };
  if (target.isAdmin) return { error: "Can't remove another owner." };

  await removeCompanyMember(target.id, userId);

  revalidatePath("/company");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Company authoring — a deliberately simple composer for now (plain text, no
// rich formatting yet) so a sub-account author has something real to submit
// and a company editor has something real to review.
// ---------------------------------------------------------------------------

export interface CompanyArticle {
  id: string;
  title: string;
  status: string;
  authorName: string;
  createdAt: string;
}

/** The signed-in member's own company articles. */
export async function listMyCompanyArticles(): Promise<CompanyArticle[]> {
  const { user, membership } = await requireAbility("write");
  const rows = await prisma.article.findMany({
    where: { authorId: user.id, ...companyArticleWhere(membership.orgId) },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, status: true, createdAt: true, author: { select: { displayName: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title || "(untitled)",
    status: r.status,
    authorName: r.author.displayName,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Author (or owner): write and submit an article in one step. */
export async function submitCompanyArticle(input: { title: string; content: string }): Promise<ActionResult> {
  const { user, membership } = await requireAbility("write");

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const content = typeof input.content === "string" ? input.content.trim() : "";
  if (!title) return { error: "Add a title." };
  if (title.length > 300) return { error: "Titles can be up to 300 characters." };
  if (content.length < 50) return { error: "Write at least a few sentences." };
  if (content.length > 100_000) return { error: "Articles can be up to 100,000 characters." };
  const overAllowance = await submissionAllowanceError(user.id);
  if (overAllowance) return { error: overAllowance };

  const category = await prisma.category.findFirst();
  if (!category) return { error: "No categories configured — contact support." };

  await prisma.article.create({
    data: {
      slug: `${membership.org.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`,
      title,
      summary: content.slice(0, 140),
      content: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: content }] }] }),
      contentType: "Blog",
      status: "in_review",
      submittedAt: new Date(),
      lane: "public",
      destination: "main_app",
      license: "all_rights_reserved",
      rightsAttested: true,
      authorId: user.id,
      categoryId: category.id,
      orgId: membership.orgId,
    },
  });

  // Notify this company's own reviewers (editors and the owner) — not platform staff.
  const editors = await prisma.orgMembership.findMany({
    where: { orgId: membership.orgId, OR: [{ orgRole: "editor" }, { isAdmin: true }], userId: { not: user.id } },
    select: { userId: true },
  });
  if (editors.length > 0) {
    await prisma.notification.createMany({
      data: editors.map((e) => ({
        userId: e.userId,
        type: "company_submitted",
        text: `${user.name ?? "An author"} submitted "${title}" for your review.`,
      })),
    });
  }

  revalidatePath("/company");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Company review queue — an editor sub-account approves/rejects only their
// own company's authors, never anyone else's. Mirrors the platform's global
// editorial actions (src/app/(portal)/editorial/actions.ts) but scoped to
// same-org authorship, since that global queue and this one must never
// overlap (see the `author.role !== "corporate"` filter in listReviewQueue()).
// ---------------------------------------------------------------------------

export interface CompanyReviewItem {
  id: string;
  title: string;
  authorName: string;
  submittedAt: string;
  content: string;
}

export async function listCompanyReviewQueue(): Promise<CompanyReviewItem[]> {
  const { user, membership } = await requireAbility("review");
  const rows = await prisma.article.findMany({
    where: {
      status: "in_review",
      // Your own articles wait for someone else.
      authorId: { not: user.id },
      ...companyArticleWhere(membership.orgId),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, content: true, createdAt: true, author: { select: { displayName: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    authorName: r.author.displayName,
    submittedAt: r.createdAt.toISOString(),
    content: r.content,
  }));
}

/** A company article waiting for review that [userId] may review (not their own). */
async function reviewableArticle(
  userId: string,
  membership: { orgId: string },
  articleId: string,
): Promise<{ error: string } | { article: { id: string; title: string; authorId: string } }> {
  const article = await prisma.article.findFirst({
    where: { id: articleId, ...companyArticleWhere(membership.orgId) },
    select: { id: true, title: true, authorId: true, status: true },
  });
  if (!article) return { error: "Not your company's article." };
  const own = ownArticleError(article, userId);
  if (own) return { error: own };
  if (article.status !== "in_review") return { error: "This article isn't waiting for review." };
  return { article };
}

export async function approveCompanyArticle(articleId: string): Promise<ActionResult> {
  const { user, membership } = await requireAbility("review");
  const found = await reviewableArticle(user.id, membership, articleId);
  if ("error" in found) return { error: found.error };
  const { article } = found;

  await prisma.article.update({
    where: { id: articleId },
    data: { status: "published", verified: true, publishedAt: new Date() },
  });
  await mintProvenance(articleId);
  await prisma.notification.create({
    data: { userId: article.authorId, type: "publish", text: `"${article.title}" was approved and published.` },
  });

  revalidatePath("/company");
  revalidatePath("/explore");
  return { ok: true };
}

export async function rejectCompanyArticle(articleId: string, reason: string): Promise<ActionResult> {
  const { user, membership } = await requireAbility("review");
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text) return { error: "A reason is required." };
  if (text.length > 2000) return { error: "Keep the reason under 2,000 characters." };
  const found = await reviewableArticle(user.id, membership, articleId);
  if ("error" in found) return { error: found.error };
  const { article } = found;

  await prisma.$transaction([
    prisma.article.update({ where: { id: articleId }, data: { status: "rejected" } }),
    prisma.revision.create({ data: { articleId, editorId: user.id, note: text } }),
    prisma.notification.create({
      data: { userId: article.authorId, type: "rejected", text: `"${article.title}" was rejected: ${text}` },
    }),
  ]);

  revalidatePath("/company");
  return { ok: true };
}

/** Owner-only: set how many extra company users to pay for (AU$5/user/month, or AU$60/user/year). */
export async function changeExtraSeats(count: number): Promise<ActionResult> {
  const { user } = await requireOwner();
  try {
    await setExtraSeats(user.id, Math.trunc(Number(count)));
  } catch (error) {
    if (error instanceof BillingError) return { error: error.message };
    console.error("[company] extra seats failed", { error: error instanceof Error ? error.message : String(error) });
    return { error: "Couldn't update your extra users right now. Please try again shortly." };
  }
  revalidatePath("/company");
  return { ok: true };
}
