import "server-only";

import type { OrgRole, Prisma } from "@/generated/prisma/client";

import { getSubmissionAllowance, upgradeMessage } from "@/lib/entitlements";

/**
 * The company article rules, shared by the website's company dashboard
 * (src/app/(portal)/company/actions.ts) and the MYHitch app (through the hub,
 * src/lib/hubCompany.ts), so both answer the same.
 */

/**
 * A company's articles. New ones carry the company (Article.orgId). Older ones
 * don't: they are the articles of the company's corporate members. A member
 * who is an individual author (an author who also owns a company, opened from
 * the MYHitch app) keeps their own articles out of the company's.
 */
export function companyArticleWhere(orgId: string): Prisma.ArticleWhereInput {
  return {
    OR: [{ orgId }, { orgId: null, author: { role: "corporate", memberships: { some: { orgId } } } }],
  };
}

/**
 * Articles for the platform's own editorial queue: not company articles, which
 * the company's own reviewers handle.
 */
export const notCompanyArticle: Prisma.ArticleWhereInput = { orgId: null, author: { role: { not: "corporate" } } };

export type CompanyAbility = "team" | "write" | "review" | "magazine" | "analytics";

/** The pages a company's owner turns on or off for each team member (OrgMembership, OrgInvite). */
export interface CompanyAccess {
  canWrite: boolean;
  canReview: boolean;
  canMagazine: boolean;
  canAnalytics: boolean;
}

export const ACCESS_KEYS = ["canWrite", "canReview", "canMagazine", "canAnalytics"] as const;

/** What a new team member gets unless the owner chooses otherwise: writing articles. */
export const DEFAULT_ACCESS: CompanyAccess = { canWrite: true, canReview: false, canMagazine: false, canAnalytics: false };

/** The access an older caller's role stands for (the MYHitch app invites by role): authors write, editors review. */
export function accessForRole(orgRole: OrgRole): CompanyAccess {
  return orgRole === "editor"
    ? { canWrite: false, canReview: true, canMagazine: true, canAnalytics: true }
    : { canWrite: true, canReview: false, canMagazine: false, canAnalytics: true };
}

/** Reads the owner's choice from untrusted input: only true counts, anything missing is off. */
export function parseAccess(raw: unknown): CompanyAccess {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { canWrite: o.canWrite === true, canReview: o.canReview === true, canMagazine: o.canMagazine === true, canAnalytics: o.canAnalytics === true };
}

/** The role that goes with an access choice, for everything that still reads orgRole (the MYHitch app, older views). */
export function roleForAccess(access: CompanyAccess): "editor" | "author" {
  return access.canReview ? "editor" : "author";
}

/**
 * What a company member may do. The owner does everything (and runs the team); everyone else has the pages the owner
 * gave them. Nobody reviews their own article - see ownArticleError - so an owner's article needs another reviewer to
 * publish it.
 */
export function companyCan(membership: { isAdmin: boolean } & CompanyAccess, ability: CompanyAbility): boolean {
  if (membership.isAdmin) return true;
  if (ability === "write") return membership.canWrite;
  if (ability === "review") return membership.canReview;
  if (ability === "magazine") return membership.canMagazine;
  if (ability === "analytics") return membership.canAnalytics;
  return false;
}

/** Why [reviewerId] can't approve or reject this article, or null if they can. */
export function ownArticleError(article: { authorId: string }, reviewerId: string): string | null {
  return article.authorId === reviewerId
    ? "You can't review your own article. Someone else in your company (an editor) has to approve it."
    : null;
}

/**
 * The plan's monthly submission allowance, as the website's submit page applies
 * it: a new company article counts like any other first submission.
 */
export async function submissionAllowanceError(userId: string): Promise<string | null> {
  const allowance = await getSubmissionAllowance(userId);
  if (allowance.allowed) return null;
  return upgradeMessage(`You've used all ${allowance.limit} article submissions your plan includes this month.`);
}
