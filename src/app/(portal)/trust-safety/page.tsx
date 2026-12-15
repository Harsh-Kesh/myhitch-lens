import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { listCommentReports } from "@/lib/comments";
import { prisma } from "@/lib/prisma";
import { listStaffActions } from "@/lib/staffAudit";
import { TrustSafetyHub, type HubTab } from "./TrustSafetyHub";

const EDITORIAL_REASONS = ["plagiarism", "category", "editorial", "other"];
/** Each queue shows the oldest this many first; the header says how many wait in all. */
const QUEUE_PAGE = 100;
const TABS: HubTab[] = ["moderation", "appeals", "comments", "activity"];

type Props = { searchParams: Promise<{ tab?: string; before?: string }> };

/** Editor/admin: copyright moderation, editorial appeals, reported comments and the staff activity log — one hub. */
export default async function TrustSafetyPage({ searchParams }: Props) {
  const session = await auth();
  if (!session?.user) return null;
  if (!["editor", "admin"].includes(session.user.role)) redirect("/explore");
  const sp = await searchParams;
  const initialTab = TABS.find((t) => t === sp.tab) ?? "moderation";

  const reportWhere = { reason: "copyright", status: { in: ["open", "under_review"] as ("open" | "under_review")[] } };
  const editorialWhere = { reason: { in: EDITORIAL_REASONS }, status: { in: ["open", "under_review"] as ("open" | "under_review")[] } };
  const [rows, appealRows, editorialAppealRows, categories, totals, commentReports, activity] = await Promise.all([
    prisma.disputeTicket.findMany({
      where: reportWhere,
      orderBy: { createdAt: "asc" },
      take: QUEUE_PAGE,
      include: { user: { select: { displayName: true } } },
    }),
    prisma.disputeTicket.findMany({
      where: { reason: "copyright", appealStatus: "pending" },
      orderBy: { appealedAt: "asc" },
      take: QUEUE_PAGE,
    }),
    prisma.disputeTicket.findMany({
      where: editorialWhere,
      orderBy: { createdAt: "asc" },
      take: QUEUE_PAGE,
      include: { user: { select: { displayName: true } } },
    }),
    prisma.category.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    Promise.all([
      prisma.disputeTicket.count({ where: reportWhere }),
      prisma.disputeTicket.count({ where: { reason: "copyright", appealStatus: "pending" } }),
      prisma.disputeTicket.count({ where: editorialWhere }),
    ]),
    listCommentReports(QUEUE_PAGE),
    listStaffActions({ before: initialTab === "activity" ? (sp.before ?? null) : null }),
  ]);

  function parseSubject(subject: string): { articleId: string; articleTitle: string } {
    const [articleId, ...rest] = subject.split(" — ");
    return { articleId: articleId.trim(), articleTitle: rest.join(" — ") || "(unknown)" };
  }

  const authorIds = new Set<string>();
  const articleByTicket = new Map<
    string,
    { articleId: string; articleTitle: string; authorId: string | null; status: string | null }
  >();
  const tickets = [...rows, ...appealRows, ...editorialAppealRows];
  // One query for every ticket's article, not one per ticket.
  const ticketArticles = await prisma.article.findMany({
    where: { id: { in: [...new Set(tickets.map((r) => parseSubject(r.subject).articleId))] } },
    select: { id: true, authorId: true, status: true },
  });
  const articleById = new Map(ticketArticles.map((a) => [a.id, a]));
  for (const r of tickets) {
    const { articleId, articleTitle } = parseSubject(r.subject);
    const article = articleById.get(articleId);
    if (article) authorIds.add(article.authorId);
    articleByTicket.set(r.id, { articleId, articleTitle, authorId: article?.authorId ?? null, status: article?.status ?? null });
  }

  const authors = await prisma.user.findMany({
    where: { id: { in: Array.from(authorIds) } },
    select: { id: true, displayName: true, copyrightStrikes: true, suspended: true },
  });
  const authorById = new Map(authors.map((a) => [a.id, a]));

  const reports = rows.map((r) => {
    const info = articleByTicket.get(r.id)!;
    const author = info.authorId ? authorById.get(info.authorId) : undefined;
    return {
      id: r.id,
      articleId: info.articleId,
      articleTitle: info.articleTitle,
      reporter: r.user.displayName,
      details: r.justify,
      createdAt: r.createdAt.toISOString(),
      authorId: info.authorId,
      authorName: author?.displayName ?? "Unknown",
      authorStrikes: author?.copyrightStrikes ?? 0,
      authorSuspended: author?.suspended ?? false,
    };
  });

  const appeals = appealRows.map((r) => {
    const info = articleByTicket.get(r.id)!;
    const author = info.authorId ? authorById.get(info.authorId) : undefined;
    return {
      id: r.id,
      articleId: info.articleId,
      articleTitle: info.articleTitle,
      appealText: r.appealText ?? "",
      appealedAt: (r.appealedAt ?? r.createdAt).toISOString(),
      authorId: info.authorId,
      authorName: author?.displayName ?? "Unknown",
      authorStrikes: author?.copyrightStrikes ?? 0,
      authorSuspended: author?.suspended ?? false,
    };
  });

  const editorialAppeals = editorialAppealRows.map((r) => {
    const info = articleByTicket.get(r.id)!;
    return {
      id: r.id,
      articleId: info.articleId,
      articleTitle: info.articleTitle,
      articleStatus: info.status ?? "unknown",
      reason: r.reason,
      justify: r.justify,
      createdAt: r.createdAt.toISOString(),
      authorName: r.user.displayName,
    };
  });

  return (
    <TrustSafetyHub
      reports={reports}
      appeals={appeals}
      editorialAppeals={editorialAppeals}
      categories={categories}
      totals={{ reports: totals[0], appeals: totals[1], editorialAppeals: totals[2] }}
      commentReports={commentReports}
      activity={{ ...activity, isFirstPage: !(initialTab === "activity" && sp.before) }}
      initialTab={initialTab}
    />
  );
}
