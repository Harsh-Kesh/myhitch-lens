import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { dashCard, dashHeading, EmptyState, StatChip } from "@/components/ui/DashboardKit";
import { BarChartIcon, BookIcon, ClockIcon, DollarSignIcon, HeartIcon, PencilIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { getAuthorSpace } from "@/lib/dashboard";
import { getMyVerification } from "@/lib/verification";
import { getNextIssueSummary } from "@/lib/magazine";
import { formatPageRange } from "@/lib/magazineLayout";
import { cn } from "@/lib/cn";
import { studentMembership } from "@/lib/research/studentDashboard";
import { VerificationStatus } from "./VerificationPanel";
import { RemovedArticles } from "./RemovedArticles";
import { DeleteDraftButton } from "./DeleteDraftButton";
import { LockedFeature } from "@/components/ui/LockedFeature";
import { getEntitlements, getSubmissionAllowance } from "@/lib/entitlements";
import { authorMagazineCard, type AuthorMagazineCard } from "@/lib/businessMagazine";
import { buttonClasses } from "@/components/ui/Button";
import { BusinessSetup } from "../company/magazine-page/BusinessSetup";
import { MonetizationPanel } from "./MonetizationPanel";
import { getConnectStatus, getPayoutHistory } from "./payoutActions";

function formatAUD(n: number): string {
  return `$${n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function tierLabel(tier: string | null): string {
  if (!tier) return "Unranked";
  return tier.charAt(0).toUpperCase() + tier.slice(1);
}

export default async function AuthorDashboardPage() {
  const session = await auth();
  // A university's students work from the Student Dashboard: their access and allowance come through the university.
  const userId = session!.user.id;
  // all independent: fetched together, so the page waits for the slowest one, not the sum of them
  const [student, space, verification, nextIssue, connectStatus, { totalWithdrawn }, entitlements, allowance, businessPage] = await Promise.all([
    userId ? studentMembership(userId) : Promise.resolve(null),
    getAuthorSpace(userId),
    getMyVerification(userId),
    getNextIssueSummary(userId),
    getConnectStatus(),
    getPayoutHistory(),
    getEntitlements(userId),
    getSubmissionAllowance(userId),
    // a failed check only hides the card; it never takes the dashboard down
    authorMagazineCard(userId).catch(() => null),
  ]);
  if (userId && student) redirect("/student");
  const name = session?.user?.name ?? "Author";
  const canMonetise = entitlements.monetisation;
  const { articles, drafts, pendingReview, removedArticles, copyrightStrikes, totalViews, totalLikes, published, totalEarnings, earningsBreakdown, walletBalance, rankPosition, rankTier, rankPoints } = space;

  return (
    <>
      <ViewHeader
        title="Author Studio"
        subtitle={canMonetise ? "Manage your profile, monitor published work, and review earnings." : "Manage your profile and monitor your published work."}
      />

      {/* Profile header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-bg-secondary p-5 max-[480px]:p-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#28abdf_0%,#020c3f_100%)] text-lg font-bold text-white">{name.charAt(0)}</div>
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 font-heading text-lg font-bold text-text-main max-[480px]:text-base">
              {name}
              <VerificationStatus isVerified={verification.isVerified} items={verification.items} badgeAvailable={entitlements.verifiedBadge} />
            </h3>
            <p className="mt-0.5 text-xs text-text-muted">
              {rankPosition != null ? (
                <>Rank <span className="font-semibold text-text-main">#{rankPosition} · {tierLabel(rankTier)} tier</span> · {rankPoints.toLocaleString("en-AU")} pts</>
              ) : (
                <span className="text-text-muted">No rank yet — publish to earn points</span>
              )}
            </p>
          </div>
        </div>
        {rankTier === "gold" && (
          <span className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-bold text-white">Premium Contributor</span>
        )}
      </div>

      {/* Quick stats */}
      <div className="mb-6 grid grid-cols-4 gap-4 max-[768px]:grid-cols-2 max-[480px]:grid-cols-1">
        <StatChip icon={<BookIcon className="size-4" />} value={published} label="Published" />
        <StatChip icon={<BarChartIcon className="size-4" />} value={totalViews.toLocaleString("en-AU")} label="Total views" />
        <StatChip icon={<HeartIcon className="size-4" />} value={totalLikes.toLocaleString("en-AU")} label="Total likes" />
        {canMonetise ? (
          <StatChip icon={<DollarSignIcon className="size-4" />} value={formatAUD(totalEarnings)} label="Earnings" accent />
        ) : (
          <StatChip
            icon={<DollarSignIcon className="size-4" />}
            value={allowance.remaining === null ? "Unlimited" : `${allowance.remaining} left`}
            label="Submissions this month"
            accent
          />
        )}
      </div>

      {businessPage && <BusinessMagazineCard card={businessPage} />}

      {/* Magazine issue */}
      <div className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>
          <BookIcon className="size-[18px] text-primary" /> MYHitch Lens Magazine
        </h3>
        <div className="grid grid-cols-2 gap-4 max-[480px]:grid-cols-1">
          <div className="rounded-lg border border-line bg-bg-primary p-4">
            <p className="text-[11px] font-medium text-text-muted uppercase">Next issue releases</p>
            <p className="mt-1 font-heading text-lg font-bold text-text-main">
              {new Date(nextIssue.nextIssueReleaseDate).toLocaleDateString("en-AU", { weekday: "long", month: "short", day: "numeric" })}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-bg-primary p-4">
            <p className="text-[11px] font-medium text-text-muted uppercase">If you published today</p>
            {nextIssue.availablePage ? (
              <>
                <p className="mt-1 font-heading text-lg font-bold text-text-main">
                  {nextIssue.availablePage.pageEnd > nextIssue.availablePage.pageStart ? "Pages" : "Page"}{" "}
                  {formatPageRange(nextIssue.availablePage.pageStart, nextIssue.availablePage.pageEnd)}
                </p>
                <p className="text-[11px] text-text-muted">of the {nextIssue.currentIssueLabel} issue</p>
              </>
            ) : (
              <>
                <p className="mt-1 font-heading text-lg font-bold text-text-main">Pages full</p>
                <p className="text-[11px] text-text-muted">
                  {nextIssue.planName} pages are taken in the {nextIssue.currentIssueLabel} issue
                </p>
              </>
            )}
          </div>
          <div className="col-span-2 rounded-lg border border-line bg-bg-primary p-4 max-[480px]:col-span-1">
            <p className="text-[11px] font-medium text-text-muted uppercase">Your plan&apos;s place in the 128-page magazine</p>
            <p className="mt-1 font-heading text-lg font-bold text-text-main">
              Pages {formatPageRange(nextIssue.planRange.from, nextIssue.planRange.to)}
            </p>
            <p className="text-[11px] text-text-muted">
              Up to {nextIssue.pagesPerArticle} page{nextIssue.pagesPerArticle === 1 ? "" : "s"} per approved article
            </p>
          </div>
        </div>
      </div>

      {/* Drafts + New article */}
      {(drafts.length > 0) && (
        <div className="mb-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className={dashHeading}>
              <PencilIcon className="size-[18px] text-primary" /> Drafts
            </h3>
          </div>
          <div className="flex flex-wrap gap-3">
            {drafts.map((draft) => (
              <div
                key={draft.id}
                className={cn(
                  "flex items-center gap-1 rounded-lg border pr-2 pl-4 transition-all hover:shadow-card",
                  draft.status === "changes_requested"
                    ? "border-warning/40 bg-warning/5 hover:border-warning"
                    : "border-line bg-bg-secondary hover:border-primary",
                )}
              >
                <Link
                  href={`${draft.format === "standalone" ? "/submit/standalone" : "/submit"}?draft=${draft.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3"
                >
                  {draft.status === "changes_requested" ? (
                    <svg className="size-4 shrink-0 text-warning" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  ) : (
                    <PencilIcon className="size-4 shrink-0 text-text-muted" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-text-main">{draft.title}</p>
                    <p className={cn("text-[11px]", draft.status === "changes_requested" ? "font-semibold text-warning" : "text-text-muted")}>
                      {draft.status === "changes_requested" ? "Revision requested — click to edit" : draft.format === "standalone" ? "Standalone draft" : "Draft"} · {new Date(draft.updatedAt).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}
                    </p>
                  </div>
                </Link>
                <DeleteDraftButton draftId={draft.id} title={draft.title} />
              </div>
            ))}
          </div>
        </div>
      )}

      {pendingReview.length > 0 && (
        <div className="mb-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className={dashHeading}>
              <ClockIcon className="size-[18px] text-primary" /> Pending Review
            </h3>
          </div>
          <div className="flex flex-wrap gap-3">
            {pendingReview.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-lg border border-line bg-bg-secondary px-4 py-3"
              >
                <ClockIcon className="size-4 shrink-0 text-text-muted" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-text-main">{item.title}</p>
                  <p className="text-[11px] text-text-muted">
                    Submitted {new Date(item.submittedAt).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })} · Awaiting editorial review
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <RemovedArticles items={removedArticles} strikes={copyrightStrikes} />

      <div className="grid grid-cols-[1.35fr_0.65fr] gap-7 max-[992px]:grid-cols-1">
        {/* Portfolio */}
        <div className={dashCard}>
          <h3 className={dashHeading}>
            <BookIcon className="size-[18px] text-primary" /> My Publications
          </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-4">
            {articles.length === 0 ? (
              <div className="col-[1/-1]">
                <EmptyState
                  text="You haven't published any articles yet."
                  cta={
                    <span className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                      <Link href="/submit" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">Write your first article</Link>
                      <Link href="/submit/standalone" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">Write a standalone article</Link>
                    </span>
                  }
                />
              </div>
            ) : (
              articles.map((article) => (
                <div key={article.id} className="group flex flex-col rounded-xl border border-line bg-bg-primary p-5 transition-all duration-200 hover:border-primary hover:shadow-card">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="rounded bg-primary-glow px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary uppercase">{article.category}</span>
                    <span className="text-[11px] text-text-muted">{article.type}</span>
                  </div>
                  <Link href={`/article?id=${article.id}`} className="mb-2 font-heading text-[15px] leading-snug font-bold text-text-main transition-colors hover:text-primary">{article.title}</Link>
                  <p className="mb-4 line-clamp-2 flex-1 text-[12.5px] text-text-muted">{article.summary}</p>
                  <div className="flex items-center justify-between border-t border-line pt-3 text-[11.5px] text-text-muted">
                    <span>{article.views.toLocaleString("en-AU")} views</span>
                    {canMonetise && article.earnings > 0 && (
                      <span className="font-semibold text-success">+{formatAUD(article.earnings)}</span>
                    )}
                  </div>
                  <Link href={`/analytics/article?id=${article.id}`} className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary hover:underline">
                    <BarChartIcon className="size-3.5" /> View analytics
                  </Link>
                </div>
              ))
            )}
          </div>
        </div>

        {canMonetise ? (
          <MonetizationPanel
            walletBalance={walletBalance}
            totalEarnings={totalEarnings}
            totalWithdrawn={totalWithdrawn}
            earningsBreakdown={earningsBreakdown}
            connectStatus={connectStatus}
          />
        ) : (
          <LockedFeature
            className="self-start"
            title="Monetisation"
            plan="Lens Professional"
            description="Earnings, your wallet and payouts."
          />
        )}
      </div>
    </>
  );
}

const BUSINESS_PAGE_STATUS: Record<Extract<AuthorMagazineCard, { kind: "page" }>["status"], string> = {
  new: "Not started",
  draft: "Draft, not sent yet",
  submitted: "With MYHitch for review",
  changes_requested: "MYHitch asked for changes",
  approved: "Approved for the issue",
};

/** Lens Business: the business's own page in the monthly Business magazine, or the one step to set it up. */
function BusinessMagazineCard({ card }: { card: NonNullable<AuthorMagazineCard> }) {
  return (
    <div className={cn(dashCard, "mb-6 border-primary/40 bg-primary-glow/40")}>
      <h3 className={dashHeading}>
        <PencilIcon className="size-[18px] text-primary" /> Your Business magazine page
        <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-bold text-white">Lens Business</span>
      </h3>
      {card.kind === "page" ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="min-w-0 text-[13px] text-text-muted">
            Your own, fully designed page in the {card.label} MYHitch Lens Business magazine:{" "}
            <span className="font-semibold text-text-main">{BUSINESS_PAGE_STATUS[card.status]}</span>.
          </p>
          <Link href="/company/magazine-page" className={buttonClasses("primary", "sm", "shrink-0")}>
            {card.canEdit ? "Open the Edit Studio" : "View the page"}
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-6 max-[900px]:grid-cols-1">
          <p className="text-[13px] text-text-muted">
            Every month MYHitch releases the Lens Business magazine, and your business gets its own page in it. Design it any way
            you like in the Edit Studio: put text and pictures anywhere, drag them around, choose colours and fonts, then send it to
            MYHitch for approval. Set it up once to start.
          </p>
          <BusinessSetup suggestedName={card.suggestedName} compact />
        </div>
      )}
    </div>
  );
}
