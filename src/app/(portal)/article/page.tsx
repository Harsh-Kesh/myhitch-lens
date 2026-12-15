import { cache } from "react";

import type { Metadata } from "next";

import Link from "next/link";

import { auth } from "@/auth";
import { academicAccessFor } from "@/lib/academic";
import { getArticle } from "@/lib/articles";
import { getOwnership } from "@/lib/marketplace";
import { ArticleView } from "./ArticleView";

type Props = { searchParams: Promise<{ id?: string }> };

// The page and its metadata both need the article; load it once per request.
const loadArticle = cache(async (id: string | undefined) => {
  if (!id) return null;
  const session = await auth();
  return getArticle(id, session?.user?.id);
});

/**
 * Lens Academic: an article its university keeps to the Lens Academic feed is for readers with Lens Academic (and
 * its author, and MYHitch editors). Both the page and its metadata check this, so a title never leaks either.
 */
const mayReadAcademic = cache(async (article: NonNullable<Awaited<ReturnType<typeof getArticle>>>) => {
  if (!article.academic?.academicOnly || article.isOwnArticle) return true;
  const session = await auth();
  if (session?.user?.role === "editor" || session?.user?.role === "admin") return true;
  const access = session?.user?.id ? await academicAccessFor(session.user.id).catch(() => null) : null;
  return Boolean(access?.enabled);
});

/** Page title and description come from the author's saved search metadata, falling back to the article's own title. */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { id } = await searchParams;
  const article = await loadArticle(id);
  if (!article) return {};
  if (!(await mayReadAcademic(article))) return { title: "Lens Academic article" };

  const title = article.seo?.title || article.title;
  if (article.format === "standalone") {
    // A standalone article has its own page: one canonical address (by slug) and searchable metadata,
    // falling back to its subtitle when the author saved no search description.
    const description = article.seo?.description || article.summary || undefined;
    const base = process.env.AUTH_URL?.replace(/\/$/, "");
    const canonical = base ? `${base}/article?id=${encodeURIComponent(article.slug)}` : undefined;
    return {
      title,
      ...(description ? { description } : {}),
      ...(article.seo?.keywords.length ? { keywords: article.seo.keywords } : {}),
      ...(canonical ? { alternates: { canonical } } : {}),
      authors: [{ name: article.author }],
      openGraph: {
        title,
        ...(description ? { description } : {}),
        type: "article",
        ...(canonical ? { url: canonical } : {}),
        ...(article.publishedAt ? { publishedTime: article.publishedAt } : {}),
        authors: [article.author],
        section: article.category,
      },
    };
  }
  return {
    title,
    ...(article.seo?.description ? { description: article.seo.description } : {}),
    ...(article.seo?.keywords.length ? { keywords: article.seo.keywords } : {}),
    openGraph: {
      title,
      ...(article.seo?.description ? { description: article.seo.description } : {}),
      type: "article",
    },
  };
}

/** Server component: fetch the article (and the viewer's like/bookmark state) from the DB. */
export default async function ArticlePage({ searchParams }: Props) {
  const { id } = await searchParams;
  const article = await loadArticle(id);

  if (!article) {
    return (
      <div className="min-h-[400px] rounded-xl border border-line bg-bg-secondary p-8 max-[640px]:p-5">
        <div className="p-10 text-center text-text-muted">
          <p>Publication not found. It may have been archived or retracted.</p>
        </div>
      </div>
    );
  }

  // Lens Academic: an article its university keeps to the Lens Academic feed is for readers with Lens Academic
  // (and its author, and MYHitch editors).
  if (article.academic?.academicOnly && !(await mayReadAcademic(article))) {
    return (
      <div className="mx-auto max-w-[560px] rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
        <p className="font-heading text-[17px] font-bold text-text-main">This article is in Lens Academic</p>
        <p className="mt-2 text-[13.5px] text-text-muted">
          {article.academic.institutionName} shares its research in the Lens Academic feed, which is open to universities on
          Lens. <Link href={`/institutions/${article.academic.institutionSlug}`} className="text-primary underline">See the institution</Link> or{" "}
          <Link href="/academic" className="text-primary underline">learn about Lens Academic</Link>.
        </p>
      </div>
    );
  }

  const ownership = await getOwnership(article.id);

  return <ArticleView article={article} ownership={ownership} />;
}
