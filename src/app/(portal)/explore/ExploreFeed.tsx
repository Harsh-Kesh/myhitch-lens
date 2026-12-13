"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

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

/** Client-side live filtering over articles fetched server-side from the DB. */
export function ExploreFeed({ articles, banner }: { articles: FeedArticle[]; banner?: ReactNode }) {
  const searchParams = useSearchParams();
  const routeCategory = searchParams.get("category");

  const [query, setQuery] = useState("");
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const selectedCategory = pickedCategory ?? routeCategory ?? "All";

  const hasActiveSearch = query.trim().length > 0 || selectedCategory !== "All" || verifiedOnly;

  const filtered = useMemo(() => {
    const search = query.toLowerCase();
    return articles.filter((article) => {
      if (verifiedOnly && !article.authorVerified) return false;
      const matchesCategory =
        selectedCategory === "All" ||
        article.category.toLowerCase() === selectedCategory.toLowerCase();
      if (!matchesCategory) return false;
      if (!search) return true;
      return (
        article.title.toLowerCase().includes(search) ||
        article.author.toLowerCase().includes(search) ||
        article.summary.toLowerCase().includes(search)
      );
    });
  }, [articles, selectedCategory, query, verifiedOnly]);

  const RECENT_COUNT = 8;
  const results = hasActiveSearch ? filtered : articles.slice(0, RECENT_COUNT);

  return (
    <>
      <ViewHeader
        title="Search Articles"
        subtitle="Find published research, reports, news, and blogs by title, author, or category."
        actions={
          <div className="max-[640px]:w-full">
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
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
            onClick={() => setPickedCategory(category)}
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
          onClick={() => setVerifiedOnly((v) => !v)}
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
    </>
  );
}
