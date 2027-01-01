import Link from "next/link";

import { auth } from "@/auth";
import { EmptyState } from "@/components/ui/DashboardKit";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { listSentMagazinePages } from "@/lib/businessMagazine";
import { listMySentIssues } from "@/lib/companyMagazine";
import { formatAud } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { settleOpenPortalOrders } from "@/lib/publicationOrders";

import { isReviewStale } from "@/lib/reviewScoring";

import { BusinessSubmissions } from "./BusinessSubmissions";
import { OwnMagazineSubmissions } from "./OwnMagazineSubmissions";
import { SubmittedArticlesTable, type ArticleReviewView, type SubmittedArticle } from "./SubmittedArticlesTable";

type ReviewRow = Omit<ArticleReviewView, "state"> & { state: ArticleReviewView["state"]; createdAt: Date };

/** A check still waiting after too long is shown as failed, so it never sits on "In review" forever. */
function toReviewView(row: ReviewRow | undefined): ArticleReviewView | null {
  if (!row) return null;
  const { createdAt, ...view } = row;
  if (view.state === "pending" && isReviewStale(createdAt)) {
    return { ...view, state: "error", error: "No result came back from the plagiarism checker. Run the check again." };
  }
  return view;
}

/** Everything the author has sent in: drafts that were never submitted aren't listed. */
function sentInBy(userId: string) {
  return prisma.article.findMany({
    where: {
      authorId: userId,
      status: { in: ["in_review", "changes_requested", "approved", "scheduled", "published", "rejected"] },
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      status: true,
      updatedAt: true,
      publishFeeCents: true,
      publicationOrders: { where: { status: "paid" }, select: { id: true }, take: 1 },
      articleReviews: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          state: true,
          plagiarismPercent: true,
          aiPercent: true,
          maxPlagiarism: true,
          maxAi: true,
          plagiarismPassed: true,
          aiPassed: true,
          error: true,
          createdAt: true,
        },
      },
    },
  });
}

export default async function SubmitArticlePage() {
  const session = await auth();
  // Lens Business: the company's magazine pages sent to MYHitch are tracked here too. A company team member (not an
  // author) only has those.
  const isAuthor = session!.user.role === "author";
  // A payment taken through the Portal whose buyer never came back to Lens is caught up (and published) here. That asks
  // the Portal, so the page reads its lists meanwhile and reads them again only when something was published.
  const [businessPages, ownIssues, caughtUp, first] = await Promise.all([
    listSentMagazinePages(session!.user.id).catch(() => []),
    listMySentIssues(session!.user.id).catch(() => []),
    settleOpenPortalOrders(session!.user.id),
    sentInBy(session!.user.id),
  ]);
  const rows = caughtUp ? await sentInBy(session!.user.id) : first;

  const articles: SubmittedArticle[] = rows.map((r) => ({
    id: r.id,
    title: r.title || "Untitled",
    submittedAt: r.updatedAt.toISOString(),
    approval:
      r.status === "in_review"
        ? "pending"
        : r.status === "changes_requested" || r.status === "rejected"
          ? "not_approved"
          : "approved",
    isPublished: r.status === "published",
    feeDue:
      r.status === "approved" && (r.publishFeeCents ?? 0) > 0 && r.publicationOrders.length === 0 ? formatAud(r.publishFeeCents!) : null,

    canEdit: r.status === "changes_requested",
    review: toReviewView(r.articleReviews[0]),
  }));

  return (
    <>
      <ViewHeader title="Submit Article" subtitle="Track your submissions, then publish what's been approved. Paid packages are paid once, after approval." />
      {businessPages.length > 0 && (
        <div className="mb-8">
          <BusinessSubmissions pages={businessPages} />
        </div>
      )}
      {ownIssues.length > 0 && (
        <div className="mb-8">
          <OwnMagazineSubmissions issues={ownIssues} />
        </div>
      )}
      {!isAuthor ? (
        businessPages.length + ownIssues.length === 0 && <EmptyState text="Nothing has been sent to MYHitch yet. Pages you send from the Magazine Page Studio show up here." />
      ) : articles.length === 0 ? (
        <EmptyState
          text="You haven't submitted any articles yet."
          cta={<Link href="/submit" className="text-[13px] font-semibold text-primary hover:underline">Write an article</Link>}
        />
      ) : (
        <SubmittedArticlesTable articles={articles} />
      )}
    </>
  );
}
