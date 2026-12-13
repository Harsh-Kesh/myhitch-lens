import "server-only";

import { prisma } from "@/lib/prisma";
import { isContactPurpose } from "@/lib/researchContactPurposes";

/**
 * Lens Academic "contact the researcher": someone (often a company on MYHitch) asks the author of a published academic
 * article about a partnership, sponsorship, licensing or hiring. Delivered in Lens as a notification and listed in the
 * author's Academic tab; the institution sees how many it gets (impact). No email address is shared either way.
 */

/** Requests one account may send in a day, and how long before it may ask the same author about the same article again. */
const DAILY_LIMIT = 5;
const REPEAT_DAYS = 14;

export type ContactResult = { ok: true } | { error: string };

export async function createResearchContact(
  fromUserId: string,
  input: { articleId: string; purpose: unknown; organisation: string; message: string },
): Promise<ContactResult> {
  if (!isContactPurpose(input.purpose)) return { error: "Choose what you'd like to talk about." };
  const message = input.message.replace(/\s+\n/g, "\n").trim().slice(0, 2000);
  if (message.length < 20) return { error: "Write a short message (at least 20 characters) so the researcher knows what you're after." };
  const organisation = input.organisation.trim().slice(0, 160) || null;

  const article = await prisma.article.findUnique({
    where: { id: input.articleId },
    select: { id: true, title: true, status: true, authorId: true, institutionId: true },
  });
  if (!article || article.status !== "published") return { error: "Article not found." };
  if (article.authorId === fromUserId) return { error: "This is your own article." };
  const affiliated =
    article.institutionId ??
    (await prisma.institutionMember.findFirst({ where: { userId: article.authorId, removedAt: null }, select: { institutionId: true } }))?.institutionId;
  if (!affiliated) return { error: "Contact requests are for Lens Academic articles." };

  const [today, repeat] = await Promise.all([
    prisma.researchContact.count({ where: { fromUserId, createdAt: { gte: new Date(Date.now() - 86_400_000) } } }),
    prisma.researchContact.findFirst({
      where: { fromUserId, articleId: article.id, createdAt: { gte: new Date(Date.now() - REPEAT_DAYS * 86_400_000) } },
      select: { id: true },
    }),
  ]);
  if (repeat) return { error: "You've already contacted the researcher about this article. They'll reply if they're interested." };
  if (today >= DAILY_LIMIT) return { error: `You can send up to ${DAILY_LIMIT} contact requests a day.` };

  const sender = await prisma.user.findUnique({ where: { id: fromUserId }, select: { displayName: true } });
  await prisma.$transaction([
    prisma.researchContact.create({
      data: { articleId: article.id, fromUserId, toUserId: article.authorId, institutionId: affiliated, organisation, purpose: input.purpose, message },
    }),
    prisma.notification.create({
      data: {
        userId: article.authorId,
        type: "system",
        text: `${sender?.displayName ?? "Someone"}${organisation ? ` (${organisation})` : ""} would like to talk about “${article.title}”. See it in Lens Academic → Industry interest.`,
      },
    }),
  ]);
  return { ok: true };
}

export interface ContactView {
  id: string;
  articleId: string;
  articleTitle: string;
  from: string;
  fromUsername: string;
  organisation: string | null;
  purpose: string;
  message: string;
  createdAt: string;
  read: boolean;
}

/** Requests the author received, newest first. */
export async function contactsForAuthor(userId: string, take = 100): Promise<ContactView[]> {
  const rows = await prisma.researchContact.findMany({
    where: { toUserId: userId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      articleId: true,
      organisation: true,
      purpose: true,
      message: true,
      createdAt: true,
      readAt: true,
      article: { select: { title: true } },
      fromUser: { select: { displayName: true, username: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    articleId: r.articleId,
    articleTitle: r.article.title,
    from: r.fromUser.displayName,
    fromUsername: r.fromUser.username,
    organisation: r.organisation,
    purpose: r.purpose,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
    read: !!r.readAt,
  }));
}

export async function markContactsRead(userId: string) {
  await prisma.researchContact.updateMany({ where: { toUserId: userId, readAt: null }, data: { readAt: new Date() } });
}
