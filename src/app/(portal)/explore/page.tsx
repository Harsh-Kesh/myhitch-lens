import { Suspense } from "react";

import { auth } from "@/auth";
import { AcademicFeedBanner } from "@/components/academic/AcademicFeedBanner";
import { ExploreFeed } from "./ExploreFeed";
import { academicAccessFor } from "@/lib/academic";
import { listPublishedArticles } from "@/lib/articles";

type Props = { searchParams: Promise<{ q?: string; category?: string; verified?: string; page?: string }> };

/** Server component: Explore searches and pages in the database (?q=, ?category=, ?verified=1, ?page=). */
export default async function ExplorePage({ searchParams }: Props) {
  const session = await auth();
  const sp = await searchParams;
  const query = {
    q: typeof sp.q === "string" ? sp.q : "",
    category: typeof sp.category === "string" ? sp.category : "All",
    verifiedOnly: sp.verified === "1",
    page: Number(sp.page) || 1,
  };
  const [result, academic] = await Promise.all([
    listPublishedArticles(query),
    session?.user?.id ? academicAccessFor(session.user.id).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <Suspense fallback={null}>
      <ExploreFeed
        articles={result.articles}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        query={query}
        banner={<AcademicFeedBanner enabled={academic?.enabled ?? false} institution={academic?.institution?.name ?? null} />}
      />
    </Suspense>
  );
}