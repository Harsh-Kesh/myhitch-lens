import { Suspense } from "react";

import { auth } from "@/auth";
import { AcademicFeedBanner } from "@/components/academic/AcademicFeedBanner";
import { ExploreFeed } from "./ExploreFeed";
import { academicAccessFor } from "@/lib/academic";
import { listPublishedArticles } from "@/lib/articles";

/** Server component: articles are read from the database, then filtered client-side. */
export default async function ExplorePage() {
  const session = await auth();
  const [articles, academic] = await Promise.all([
    listPublishedArticles(),
    session?.user?.id ? academicAccessFor(session.user.id).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <Suspense fallback={null}>
      <ExploreFeed
        articles={articles}
        banner={<AcademicFeedBanner enabled={academic?.enabled ?? false} institution={academic?.institution?.name ?? null} />}
      />
    </Suspense>
  );
}
