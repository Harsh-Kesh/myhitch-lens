import type { Prisma } from "@/generated/prisma/client";

/**
 * Hides articles MYHitch NexBoard rejected (NexBoard plan 13zj; lib/nexboardReview.ts). A rejected article is also sent back to
 * changes_requested, so every "published" list drops it anyway; this keeps it hidden if it is ever published again unchanged.
 * Spread into every query that shows articles to readers or the MYHitch app. Kept apart so list modules import nothing else.
 */
export const NOT_REJECTED = { NOT: { nexboardReview: { is: { status: "rejected" } } } } satisfies Prisma.ArticleWhereInput;

/**
 * Hides Lens Academic articles their university keeps to the Lens Academic feed (Institution.showOnPublicLens off at
 * submission; lib/institutions.ts). Spread into every public reader list: Explore, categories, the magazine and the
 * MYHitch app. Their authors' own lists and MYHitch's review queues still show them.
 */
export const ON_PUBLIC_LENS = { academicOnly: false } satisfies Prisma.ArticleWhereInput;
