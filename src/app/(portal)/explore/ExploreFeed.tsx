"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";

import { ArticleCard, articlesGrid } from "@/components/ui/ArticleCard";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import { CATEGORY_FILTERS } from "@/data/categories";
import type { FeedArticle } from "@/lib/types";

const CATEGORIES = CATEGORY_FILTERS;
const CATEGORY_LABELS: Record<string, string> = { All: "All Categories" };

const categoryTag =
  "shrink-0 cursor-pointer rounded-[50px] border px-3.5 py-1.5 text-[12.5px] font-[550] whitespace-nowrap transition-all duration-200";

type Query = { q: string; category: string; verifiedOnly: boolean };

/** The Explore URL for a search (page 1 unless given). */
function hrefFor(path: string, q: Query, page = 1): string {
  const p = new URLSearchParams();
  if (q.q.trim()) p.set("q", q.q.trim());
  if (q.category && q.category !== "All") p.set("category", q.category);
  if (q.verifiedOnly) p.set("verified", "1");
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `${path}?${s}` : path;
}

/** Explore: the search lives in the URL and the database does the searching and paging (lib/articles.ts). */
export function ExploreFeed({
  articles,
  total,
  page,
  pageSize,
  query,
  banner,
}: {
  articles: FeedArticle[];
  total: number;
  page: number;
  pageSize: number;
  query: Query;
  banner?: ReactNode;
}) {
  const router = useRouter();
  const path = usePathname();
  const [isPending, startTransition] = useTransition();
  const [text, setText] = useState(query.q);
  const selectedCategory = query.category || "All";
  const verifiedOnly = query.verifiedOnly;
  const hasActiveSearch = query.q.trim().length > 0 || selectedCategory !== "All" || verifiedOnly;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  function go(next: Query) {
    startTransition(() => router.replace(hrefFor(path, next), { scroll: false }));
  }

  // Typing searches once the person pauses, not on every key.
  const { q: currentQ, category: currentCategory, verifiedOnly: currentVerified } = query;
  useEffect(() => {
    if (text.trim() === currentQ.trim()) return;
    const t = setTimeout(() => {
      startTransition(() => router.replace(hrefFor(path, { q: text, category: currentCategory, verifiedOnly: currentVerified }), { scroll: false }));
    }, 400);
    return () => clearTimeout(t);
  }, [text, currentQ, currentCategory, currentVerified, path, router]);

  const results = articles;

  return (
    <>
      <ViewHeader
        title="Search Articles"
        subtitle="Find published research, reports, news, and blogs by title, author, or category."
        actions={
          <div className="max-[640px]:w-full">
            <input
              type="text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={100}
              placeholder="Search title, keywords, authors..."
              className="w-[280px] rounded-lg border border-line bg-bg-secondary px-[18px] py-2.5 text-[13.5px] leading-[normal] text-text-main outline-none transition-all duration-200 focus:border-primary focus:ring-2 focus:ring-primary/20 max-[640px]:w-full"
            />
          </div>
        }
      />

      {banner}

      <div className="mb-8 flex items-center gap-2.5 overflow-x-auto pb-2">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => go({ ...query, q: text, category })}
            className={cn(
              categoryTag,
              category === selectedCategory
                ? "border-primary bg-primary text-text-inverse"
                : "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main",
            )}
          >
            {CATEGORY_LABELS[category] ?? category}
          </button>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-line" />
        <button
          type="button"
          onClick={() => go({ ...query, q: text, verifiedOnly: !verifiedOnly })}
          aria-pressed={verifiedOnly}
          className={cn(
            categoryTag,
            "inline-flex items-center gap-1.5",
            verifiedOnly
              ? "border-primary bg-primary text-text-inverse"
              : "border-line bg-bg-secondary text-text-muted hover:border-line-hover hover:text-text-main",
          )}
        >
          {!verifiedOnly && <VerifiedBadge size="xs" />} Verified voices
        </button>
      </div>

      {hasActiveSearch && (
        <p className="mb-4 text-[12.5px] text-text-muted" aria-live="polite">
          {isPending ? "Searching…" : `${total.toLocaleString("en-AU")} article${total === 1 ? "" : "s"} found.`}
        </p>
      )}
      {!hasActiveSearch && articles.length > 0 && (
        <p className="mb-4 text-[12.5px] text-text-muted">
          Recently published — search above to find something specific.
        </p>
      )}

      <div className={articlesGrid}>
        {results.length === 0 ? (
          <p className="col-[1/-1] p-10 text-center text-text-muted">
            {hasActiveSearch ? "No articles match this search." : "No published articles yet."}
          </p>
        ) : (
          results.map((article) => <ArticleCard key={article.id} article={article} />)
        )}
      </div>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-4 text-[13px] font-semibold" aria-label="Pages">
          {page > 1 ? (
            <Link href={hrefFor(path, query, page - 1)} className="text-primary hover:underline">
              ← Newer
            </Link>
          ) : (
            <span className="text-text-muted/50">← Newer</span>
          )}
          <span className="text-text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={hrefFor(path, query, page + 1)} className="text-primary hover:underline">
              Older →
            </Link>
          ) : (
            <span className="text-text-muted/50">Older →</span>
          )}
        </nav>
      )}
    </>
  );
}
