"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { BookmarkIcon, HeartIcon, LinkIcon } from "@/components/ui/icons";
import { MagazinePage } from "@/components/ui/MagazinePage";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { cn } from "@/lib/cn";
import type { ArticleDetail } from "@/lib/articles";
import type { OwnershipInfo } from "@/lib/marketplace";
import { licenseShort } from "@/lib/licenses";
import { PromoteTools } from "./PromoteTools";
import { StandaloneArticle } from "./StandaloneArticle";
import { AcademicByline } from "@/components/academic/AcademicByline";
import { deleteComment, postComment, recordArticleShare, recordArticleView, reportComment, reportCopyright, toggleBookmark, toggleFollow, toggleLike } from "./actions";

const actionButton =
  "flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-60";

export function ArticleView({
  article,
  ownership,
}: {
  article: ArticleDetail;
  ownership?: OwnershipInfo | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [draftComment, setDraftComment] = useState("");

  // Count one view per article per browser session (dedupes refreshes).
  useEffect(() => {
    if (article.isOwnArticle) return;
    const key = `viewed:${article.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    void recordArticleView(article.id);
  }, [article.id, article.isOwnArticle]);

  function runLike() {
    startTransition(async () => {
      await toggleLike(article.id);
      router.refresh();
    });
  }
  function runBookmark() {
    startTransition(async () => {
      await toggleBookmark(article.id);
      router.refresh();
    });
  }
  function runFollow() {
    startTransition(async () => {
      await toggleFollow(article.authorId);
      router.refresh();
    });
  }
  async function runShare() {
    const url = `${window.location.origin}/article?id=${article.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: article.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        alert("Link copied to clipboard!");
      }
    } catch {
      return; // native share sheet was cancelled — don't count it
    }
    startTransition(async () => {
      await recordArticleShare(article.id);
      router.refresh();
    });
  }
  function runReport() {
    const details = window.prompt(
      "Report this article for copyright infringement. Describe the issue (e.g. where the original was published):",
      "",
    );
    if (details === null) return;
    startTransition(async () => {
      const res = await reportCopyright(article.id, details);
      if ("error" in res) alert(res.error);
      else alert("Thanks — your report was sent to the moderation team.");
    });
  }

  function runPostComment() {
    const text = draftComment.trim();
    if (!text) return;
    startTransition(async () => {
      const res = await postComment(article.id, text);
      if (res && "error" in res) {
        alert(res.error);
        return;
      }
      setDraftComment("");
      router.refresh();
    });
  }

  function runDeleteComment(commentId: string, mine: boolean) {
    if (!window.confirm(mine ? "Delete your comment?" : "Delete this comment? This can't be undone.")) return;
    startTransition(async () => {
      const res = await deleteComment(commentId);
      if ("error" in res) alert(res.error);
      router.refresh();
    });
  }

  function runReportComment(commentId: string) {
    const reason = window.prompt("Report this comment to the MYHitch team. What is wrong with it (abuse, spam, personal details...)?", "");
    if (reason === null) return;
    startTransition(async () => {
      const res = await reportComment(commentId, reason);
      if ("error" in res) alert(res.error);
      else alert("Thanks. The MYHitch team will look at this comment.");
    });
  }

  return (
    <>
      <button type="button" onClick={() => router.back()} className={buttonClasses("secondary", "sm", "mb-5")}>
        ← Back
      </button>

      {ownership && (
        <div className="mx-auto mb-5 flex max-w-[600px] flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-bg-tertiary px-4 py-3">
          <span className="rounded bg-text-muted/10 px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide text-text-muted uppercase">
            Owned by
          </span>
          <span className="text-[12.5px] text-text-muted">
            <strong className="text-text-main">{ownership.brandName}</strong>
            {ownership.tagline && <span> — “{ownership.tagline}”</span>}
            <span> · Written by {article.author} (Verified)</span>
          </span>
        </div>
      )}

      {/* The magazine page IS the article — same design and pagination the
          author saw in their submit-flow preview, minus the masthead logo
          (already shown throughout the app's own chrome) but keeping the
          watermark. */}
      {article.format === "standalone" ? (
        // A standalone article (Independent Article Exchange) is a web article on its own page, never a magazine page.
        <StandaloneArticle article={article} pending={isPending} onLike={runLike} onBookmark={runBookmark} onShare={runShare} />
      ) : (
        <MagazinePage
          title={article.title}
          content={article.content}
          author={article.author}
          category={article.category}
          articleId={article.id}
          showMasthead={false}
          allowIssueBrowsing={false}
        />
      )}

      <div className={cn("mx-auto mt-6 rounded-xl border border-line bg-bg-secondary p-6 max-[640px]:p-5", article.format === "standalone" ? "max-w-[720px]" : "max-w-[600px]")}>
        <div className="mb-6 flex flex-wrap items-center gap-y-3 rounded-lg border border-line bg-bg-primary px-[18px] py-3 max-[480px]:px-4">
          <div className="mr-3 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-text-inverse">
            {article.author.charAt(0)}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1 text-[13.5px] font-semibold">
              {article.author}
              {article.authorVerified && <VerifiedBadge size="xs" />}
            </span>
            <span className="text-[11px] text-text-muted">
              {article.authorRank} · {article.followerCount.toLocaleString("en-AU")} followers
            </span>
            {article.format !== "standalone" && (
              <div className="mt-1">
                <AcademicByline article={article} published={!!article.publishedAt} />
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!article.isOwnArticle && (
              <button
                type="button"
                disabled={isPending}
                onClick={runFollow}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60",
                  article.followingAuthor
                    ? "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main"
                    : "border-primary bg-primary text-text-inverse hover:bg-primary-hover",
                )}
              >
                {article.followingAuthor ? "Following" : "+ Follow"}
              </button>
            )}
            <button type="button" aria-label="Toggle bookmark" aria-pressed={article.bookmarked} disabled={isPending} onClick={runBookmark} className={cn(actionButton, article.bookmarked ? "border-primary bg-primary-glow text-primary [&_svg]:fill-primary" : "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main")}>
              <BookmarkIcon className="size-3.5" />
            </button>
            <button type="button" aria-label="Toggle like" aria-pressed={article.liked} disabled={isPending} onClick={runLike} className={cn(actionButton, article.liked ? "border-[#ef4444] bg-[rgba(239,68,68,0.1)] text-[#ef4444] [&_svg]:fill-[#ef4444]" : "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main")}>
              <HeartIcon className="size-3.5" />
              <span>{article.likes}</span>
            </button>
            <button type="button" aria-label="Share article" disabled={isPending} onClick={runShare} className={cn(actionButton, "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main")}>
              <LinkIcon className="size-3.5" />
              <span>{article.shares}</span>
            </button>
          </div>
        </div>

        {article.isOwnArticle && <PromoteTools articleId={article.id} />}

        {/* Rights / copyright bar */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-primary px-4 py-3 text-[12px] text-text-muted">
          <span>
            <strong className="text-text-main">© {article.author}.</strong>{" "}
            {licenseShort(article.license)}. Reproduced only with permission.{" "}
            <a href={`/verify?id=${article.id}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">
              Verify authenticity
            </a>
          </span>
          <button
            type="button"
            onClick={runReport}
            disabled={isPending}
            className="shrink-0 rounded-md border border-line px-3 py-1.5 text-[11.5px] font-semibold text-text-muted hover:border-danger/40 hover:text-danger disabled:opacity-60"
          >
            Report copyright
          </button>
        </div>

        <div id="discussion" className="scroll-mt-20">
          <h3 className="mb-4 font-heading text-base leading-[1.25] font-bold text-text-main">Discussion ({article.commentsTotal})</h3>
          {article.isOwnArticle ? (
            <p className="mb-6 rounded-lg border border-line bg-bg-primary p-3 text-center text-[12.5px] text-text-muted">
              Authors can’t comment on their own article.
            </p>
          ) : (
            <div className="mb-6 flex flex-col gap-3">
              <textarea rows={2} maxLength={2000} className={formControl} placeholder="Join the discussion under verified guidelines..." value={draftComment} onChange={(event) => setDraftComment(event.target.value)} />
              <Button size="sm" className="self-start" disabled={isPending} onClick={runPostComment}>Post Comment</Button>
            </div>
          )}
          <div className="flex flex-col gap-4">
            {article.comments.length === 0 ? (
              <p className="p-3 text-center text-[12.5px] text-text-muted">No comments yet. Be the first to start the discussion.</p>
            ) : (
              article.comments.map((comment) => (
                <div key={comment.id} className="mb-3 rounded-lg border border-line bg-bg-primary p-4">
                  <div className="mb-2 flex justify-between text-[11.5px]">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {comment.author}
                      {comment.verified && <VerifiedBadge size="xs" />}
                    </span>
                    <span className="text-text-muted">{comment.date}</span>
                  </div>
                  <p className="text-[13px] whitespace-pre-line text-text-main">{comment.text}</p>
                  {(comment.canDelete || !comment.mine) && (
                    <div className="mt-2 flex gap-3 text-[11.5px] font-semibold">
                      {comment.canDelete && (
                        <button type="button" disabled={isPending} onClick={() => runDeleteComment(comment.id, comment.mine)} className="cursor-pointer text-text-muted hover:text-danger disabled:opacity-60">
                          Delete
                        </button>
                      )}
                      {!comment.mine && (
                        <button type="button" disabled={isPending} onClick={() => runReportComment(comment.id)} className="cursor-pointer text-text-muted hover:text-danger disabled:opacity-60">
                          Report
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
            {article.commentsTotal > article.comments.length && (
              <p className="text-center text-[12px] text-text-muted">Showing the newest {article.comments.length} of {article.commentsTotal} comments.</p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
