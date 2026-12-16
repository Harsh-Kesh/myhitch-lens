import "server-only";

import { findMembership } from "@/lib/institutions";
import { NOT_REJECTED } from "@/lib/nexboardFilter";
import { ROLE_LABELS } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import type { R } from "@/lib/research/papers";

/**
 * Career tools in the Research Studio: the public student portfolio (shown only when the student turns it on), the
 * CV built from the same facts, and the opportunities board (MYHitch's listed opportunities plus industry interest
 * in the student's own published research).
 */

export interface PortfolioData {
  username: string;
  name: string;
  avatarUrl: string | null;
  bio: string | null;
  skills: string[];
  education: string | null;
  website: string | null;
  orcidId: string | null;
  orcidVerified: boolean;
  institution: { name: string; slug: string; role: string } | null;
  publications: { title: string; slug: string; contentType: string; publishedAt: string | null; doi: string | null; institution: string | null }[];
  awards: { award: string; paperTitle: string; awardedAt: string | null }[];
  peerReviews: number;
  contributorPoints: number;
  contributorTier: string;
  memberSince: string;
}

/** `publicView`: leave out articles their university keeps to the Lens Academic feed. */
async function gather(userId: string, publicView: boolean): Promise<Omit<PortfolioData, "username"> | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      displayName: true,
      createdAt: true,
      profile: { select: { bio: true, expertise: true, education: true, website: true, avatarUrl: true, orcidId: true, orcidVerifiedAt: true } },
      rank: { select: { points: true, tier: true } },
    },
  });
  if (!user) return null;
  const [membership, articles, awards, peerReviews] = await Promise.all([
    findMembership(userId),
    prisma.article.findMany({
      where: { authorId: userId, status: "published", ...NOT_REJECTED, ...(publicView ? { academicOnly: false } : {}) },
      orderBy: { publishedAt: "desc" },
      take: 100,
      select: { title: true, slug: true, contentType: true, publishedAt: true, doi: true, institution: { select: { name: true } } },
    }),
    prisma.researchPaper.findMany({ where: { ownerId: userId, award: { not: null } }, orderBy: { awardedAt: "desc" }, select: { award: true, title: true, awardedAt: true } }),
    prisma.peerReview.count({ where: { reviewerId: userId } }),
  ]);
  return {
    name: user.displayName,
    avatarUrl: user.profile?.avatarUrl ?? null,
    bio: user.profile?.bio ?? null,
    skills: user.profile?.expertise ?? [],
    education: user.profile?.education ?? null,
    website: user.profile?.website ?? null,
    orcidId: user.profile?.orcidId ?? null,
    orcidVerified: Boolean(user.profile?.orcidVerifiedAt),
    institution: membership ? { name: membership.institution.name, slug: membership.institution.slug, role: ROLE_LABELS[membership.role] } : null,
    publications: articles.map((a) => ({ title: a.title, slug: a.slug, contentType: a.contentType, publishedAt: a.publishedAt?.toISOString() ?? null, doi: a.doi, institution: a.institution?.name ?? null })),
    awards: awards.map((a) => ({ award: a.award!, paperTitle: a.title || "Untitled paper", awardedAt: a.awardedAt?.toISOString() ?? null })),
    peerReviews,
    contributorPoints: user.rank?.points ?? 0,
    contributorTier: user.rank?.tier ?? "bronze",
    memberSince: user.createdAt.toISOString(),
  };
}

/** The public portfolio by username, or null when it doesn't exist or isn't public. */
export async function publicPortfolio(username: string): Promise<PortfolioData | null> {
  if (!/^[A-Za-z0-9_.-]{1,60}$/.test(username)) return null;
  const user = await prisma.user.findUnique({ where: { username }, select: { id: true, username: true, suspended: true, profile: { select: { portfolioPublic: true } } } });
  if (!user || user.suspended || !user.profile?.portfolioPublic) return null;
  const data = await gather(user.id, true);
  return data ? { ...data, username: user.username } : null;
}

/** The signed-in student's own portfolio data (public or not), for the CV and the settings page. */
export async function myPortfolio(userId: string): Promise<(PortfolioData & { email: string; portfolioPublic: boolean }) | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, email: true, profile: { select: { portfolioPublic: true } } } });
  if (!user) return null;
  const data = await gather(userId, false);
  return data ? { ...data, username: user.username, email: user.email, portfolioPublic: user.profile?.portfolioPublic ?? false } : null;
}

export async function savePortfolioSettings(userId: string, input: { portfolioPublic: unknown; education: unknown }): Promise<R> {
  const education = typeof input.education === "string" ? input.education.trim().slice(0, 300) || null : null;
  await prisma.profile.upsert({
    where: { userId },
    update: { portfolioPublic: input.portfolioPublic === true, education },
    create: { userId, portfolioPublic: input.portfolioPublic === true, education },
  });
  return { ok: true };
}

export interface OpportunityBoard {
  listed: { id: string; platform: string; title: string; description: string; category: string | null; postedAt: string }[];
  interest: { articleTitle: string; organisation: string | null; purpose: string; createdAt: string }[];
}

/** MYHitch's active listed opportunities, and industry contact requests about the student's own published work. */
export async function opportunityBoard(userId: string): Promise<OpportunityBoard> {
  const [listed, interest] = await Promise.all([
    prisma.externalOpportunity.findMany({ where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, platform: true, title: true, description: true, category: true, createdAt: true } }),
    prisma.researchContact.findMany({ where: { toUserId: userId }, orderBy: { createdAt: "desc" }, take: 30, select: { organisation: true, purpose: true, createdAt: true, article: { select: { title: true } } } }),
  ]);
  return {
    listed: listed.map((o) => ({ id: o.id, platform: o.platform, title: o.title, description: o.description, category: o.category, postedAt: o.createdAt.toISOString() })),
    interest: interest.map((c) => ({ articleTitle: c.article.title, organisation: c.organisation, purpose: c.purpose, createdAt: c.createdAt.toISOString() })),
  };
}
