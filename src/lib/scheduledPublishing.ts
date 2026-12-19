import "server-only";

import { revalidatePath } from "next/cache";

import { moveAtRenewal } from "@/lib/billing";
import { advancePriceChanges } from "@/lib/lensPrices";
import { syncDueTerms } from "@/lib/businessTerms";
import { prisma } from "@/lib/prisma";
import { mintProvenance } from "@/lib/provenance";

/**
 * Publishing at a chosen time. An editor who approves with a future date leaves
 * the article "scheduled" (scheduledAt set, not public, nobody notified); the
 * jobs worker (startJobsWorker, from instrumentation.ts) releases it once the
 * time has come. Both paths finish with `announcePublished`.
 */

/** A date this close to now (or earlier) publishes straight away. */
const NOW_SLACK_MS = 60_000;

export function isFutureSchedule(when: Date, now = Date.now()): boolean {
  return when.getTime() - now > NOW_SLACK_MS;
}

/** After an article has gone live: its content credential, and a notice to everyone who follows the author. */
export async function announcePublished(articleId: string): Promise<void> {
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { title: true, authorId: true, author: { select: { displayName: true } } },
  });
  if (!article) return;

  // Mint a tamper-evident content credential (provenance) at publication.
  await mintProvenance(articleId);

  const followers = await prisma.follow.findMany({
    where: { followingId: article.authorId },
    select: { followerId: true },
  });
  if (followers.length > 0) {
    await prisma.notification.createMany({
      data: followers.map((f) => ({
        userId: f.followerId,
        type: "publish",
        text: `${article.author.displayName} published a new article: “${article.title}”.`,
      })),
    });
  }
}

/**
 * Publish every scheduled article whose time has come. Each one is claimed on
 * its own (status still "scheduled"), so two servers running this at once never
 * announce an article twice.
 */
export async function releaseDueArticles(now = new Date()): Promise<number> {
  const due = await prisma.article.findMany({
    where: { status: "scheduled", scheduledAt: { lte: now } },
    select: { id: true, scheduledAt: true },
    orderBy: { scheduledAt: "asc" },
    take: 50,
  });
  let released = 0;
  for (const a of due) {
    const claimed = await prisma.article.updateMany({
      where: { id: a.id, status: "scheduled" },
      data: { status: "published", publishedAt: a.scheduledAt ?? now },
    });
    if (claimed.count !== 1) continue;
    released++;
    try {
      await announcePublished(a.id);
    } catch (e) {
      console.error("[schedule] announcing a released article failed", { articleId: a.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (released > 0) {
    try {
      revalidatePath("/explore");
      revalidatePath("/editorial");
    } catch {
      // outside a request (the background worker): pages are dynamic and pick it up on their next render
    }
  }
  return released;
}

// ── The worker ────────────────────────────────────────────────────────────────────────────────────────────────────

const TICK_MS = 60_000;
const worker = globalThis as unknown as { lensJobsWorker?: ReturnType<typeof setInterval> };

/** Started once per server (instrumentation.ts): releases scheduled articles, and applies NexBoard price changes and business terms, every minute. */
export function startJobsWorker(): void {
  if (worker.lensJobsWorker) return;
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await releaseDueArticles();
    } catch (e) {
      console.error("[schedule] release run failed", { error: e instanceof Error ? e.name : "unknown" });
    }
    // NexBoard price changes: offer a changed Lens price once it can be, and move customers told about it at renewal
    try {
      await advancePriceChanges();
      await moveAtRenewal();
      // a business's own terms that start or end now (NexBoard plan 13zz66)
      await syncDueTerms();
    } catch (e) {
      console.error("[schedule] price run failed", { error: e instanceof Error ? e.name : "unknown" });
    } finally {
      busy = false;
    }
  }, TICK_MS);
  timer.unref?.();
  worker.lensJobsWorker = timer;
}
