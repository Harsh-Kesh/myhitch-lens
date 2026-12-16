"use client";

import Link from "next/link";
import type { CSSProperties } from "react";

import { BookmarkIcon, BriefcaseIcon, HeartIcon, LinkIcon, SendIcon } from "@/components/ui/icons";
import { RichContentRenderer } from "@/components/ui/RichEditor";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { AcademicByline } from "@/components/academic/AcademicByline";
import { cn } from "@/lib/cn";
import type { ArticleDetail } from "@/lib/articles";
import { languageLabel } from "@/lib/articleTemplates";
import { lookStyle, splitForLook } from "@/lib/templateLook";

const portalUrl = process.env.NEXT_PUBLIC_PORTAL_URL;

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "long", year: "numeric" });
}

/**
 * The reading page of a standalone article (Independent Article Exchange, spec section 2): a web article on its
 * own, never a magazine page. Order: category, headline, subtitle, author and date, disclosure, content,
 * VIBE / comment / share / save, then the commercial opportunities link.
 *
 * The article shows its own template version's look (contract 13zz11): fonts, colours, heading and quote styles,
 * column width, drop cap, boxed blocks and the cover layout. The order of the page is not part of the template.
 */
export function StandaloneArticle({
  article,
  pending,
  onLike,
  onBookmark,
  onShare,
}: {
  article: ArticleDetail;
  pending: boolean;
  onLike: () => void;
  onBookmark: () => void;
  onShare: () => void;
}) {
  const published = formatDate(article.publishedAt);
  const view = article.templateView;
  const look = view?.look ?? null;
  const parts = splitForLook(article.content, view);
  const beside = look?.coverLayout === "beside_headline" && parts.cover !== null;
  // the read-only editor keeps its writing padding and 60vh minimum height; a reading page needs neither
  const reader = "[&_.ProseMirror]:min-h-0! [&_.ProseMirror]:px-0! [&_.ProseMirror]:py-0!";
  const coverClass = cn(reader, "[&_.rt-media]:my-0! [&_.rt-media-box]:w-full! [&_.rt-media-box]:mx-0!");
  const action =
    "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold text-text-muted transition-colors hover:bg-surface-hover hover:text-text-main disabled:opacity-60";

  return (
    <article
      lang={article.language}
      style={view ? (lookStyle(view) as CSSProperties) : undefined}
      data-heading-style={look?.headingStyle}
      data-quote-style={look?.quoteStyle}
      data-drop-cap={look?.dropCap ? "true" : undefined}
      className={cn(
        "mx-auto rounded-xl border border-line bg-bg-secondary px-10 py-9 max-[640px]:px-5 max-[640px]:py-6",
        look?.bodyWidth === "narrow" ? "max-w-[640px]" : "max-w-[720px]",
        view && "tpl-look",
      )}
    >
      <header>
        <div className={cn(beside && "grid grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] items-center gap-6 max-[640px]:flex max-[640px]:flex-col-reverse max-[640px]:items-stretch max-[640px]:gap-4")}>
          <div className="min-w-0">
            <p className={cn("text-[12px] font-bold tracking-[0.08em] uppercase", view ? "tpl-accent" : "text-primary")}>{article.category}</p>
            <h1 className={cn("mt-2 text-[34px] leading-[1.15] font-bold max-[640px]:text-[26px]", view ? "tpl-heading" : "font-heading text-text-main")}>
              {article.title}
            </h1>
            {article.summary && article.summary !== article.title && (
              <p className="mt-3 text-[16.5px] leading-[1.5] text-text-muted max-[640px]:text-[15px]">{article.summary}</p>
            )}
          </div>
          {beside && (
            <div className={coverClass}>
              <RichContentRenderer content={parts.cover!} />
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center gap-3 border-b border-line pb-5">
          <div
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-text-inverse"
          >
            {article.author.charAt(0)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-[14px] font-semibold text-text-main">
              By {article.author}
              {article.authorVerified && <VerifiedBadge size="xs" />}
            </p>
            <p className="text-[12px] text-text-muted">
              {published ? <time dateTime={article.publishedAt ?? undefined}>{published}</time> : "Not published yet"}
              {" · "}
              {article.readTimeMin} min read
              {article.language !== "en" && <> · {languageLabel(article.language)}</>}
            </p>
            <div className="mt-1">
              <AcademicByline article={article} published={!!article.publishedAt} />
            </div>
          </div>
          {view && (
            <span className="shrink-0 rounded-full border border-line px-2.5 py-1 text-[10.5px] font-semibold text-text-muted max-[480px]:hidden">
              {view.name}
            </span>
          )}
        </div>
      </header>

      {article.sponsor && (
        <aside
          aria-label="Sponsorship disclosure"
          className="mt-5 rounded-lg border border-primary/25 bg-primary-glow px-4 py-3 text-center"
        >
          <p className="text-[10px] font-bold tracking-[0.12em] text-text-muted uppercase">Sponsored · Paid partnership</p>
          <p className="mt-0.5 text-[13.5px] font-semibold text-text-main">This article is sponsored by {article.sponsor}.</p>
        </aside>
      )}

      {parts.cover && !beside && (
        <div className={cn("mt-5 -mx-10 max-[640px]:-mx-5 [&_img]:rounded-none!", coverClass)}>
          <RichContentRenderer content={parts.cover} />
        </div>
      )}

      <div className={cn("mt-5 text-[15.5px] leading-[1.7]", reader, view && "tpl-body")}>
        {parts.segments.map((segment, i) =>
          segment.boxed ? (
            // the read-only editor paints its own white card (a utility class); inside a box the tint shows through
            <div key={i} className="tpl-box [&>div]:bg-transparent!">
              <RichContentRenderer content={segment.content} />
            </div>
          ) : (
            <div key={i}>
              <RichContentRenderer content={segment.content} />
            </div>
          ),
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-1 border-y border-line py-2">
        <button
          type="button"
          aria-label="VIBE this article"
          aria-pressed={article.liked}
          disabled={pending}
          onClick={onLike}
          className={cn(action, article.liked && "text-[#ef4444] [&_svg]:fill-[#ef4444]")}
        >
          <HeartIcon className="size-4" /> VIBE <span className="font-normal">{article.likes}</span>
        </button>
        <a href="#discussion" className={action}>
          <SendIcon className="size-4" /> Comment <span className="font-normal">{article.commentsTotal}</span>
        </a>
        <button type="button" aria-label="Share this article" disabled={pending} onClick={onShare} className={action}>
          <LinkIcon className="size-4" /> Share <span className="font-normal">{article.shares}</span>
        </button>
        <button
          type="button"
          aria-label="Save this article"
          aria-pressed={article.bookmarked}
          disabled={pending}
          onClick={onBookmark}
          className={cn(action, article.bookmarked && "text-primary [&_svg]:fill-primary")}
        >
          <BookmarkIcon className="size-4" /> {article.bookmarked ? "Saved" : "Save"}
        </button>
      </div>

      <section
        aria-labelledby="commercial-opportunities"
        className="mt-6 flex gap-4 rounded-xl border border-primary/20 bg-primary-glow p-5 max-[480px]:flex-col max-[480px]:gap-3"
      >
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-bg-secondary">
          <BriefcaseIcon className="size-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="commercial-opportunities" className="font-heading text-[16px] font-bold text-text-main">
            Commercial opportunities
          </h2>
          {article.isOwnArticle ? (
            <>
              <p className="mt-1 text-[13px] text-text-muted">
                {article.publishedAt
                  ? "The Exchange Hub takes articles before they are published, so this one can't be listed there now. Start your next sponsored, licensed or commissioned piece in the Exchange Hub."
                  : "Offer this article to businesses for sponsorship, advertising, licensing or commissioned content."}
              </p>
              <Link
                href="/exchange"
                className="mt-3 inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-[13px] font-semibold text-text-inverse hover:bg-primary-hover"
              >
                {article.publishedAt ? "Open the Exchange Hub" : "List it in the Exchange Hub"} <span aria-hidden>›</span>
              </Link>
            </>
          ) : (
            <>
              <p className="mt-1 text-[13px] text-text-muted">
                {article.author} is available for sponsorship, advertising, article licensing and commissioned content.
              </p>
              {portalUrl && (
                <a
                  href={portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-[13px] font-semibold text-text-inverse hover:bg-primary-hover"
                >
                  Connect via MYHitch Business Hub <span aria-hidden>›</span>
                </a>
              )}
            </>
          )}
          <p className="mt-2.5 text-[11px] text-text-muted">Commercial transactions are subject to a 2.5% MYHitch platform fee.</p>
        </div>
      </section>
    </article>
  );
}
