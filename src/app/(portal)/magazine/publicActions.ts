"use server";

import { auth } from "@/auth";
import { getMagazinePlacement as getPlacement, listIssueArticles, type IssueArticleRow, type MagazinePlacement } from "@/lib/magazine";

/**
 * Client-callable wrappers (src/lib/magazine.ts is server-only, not a server action). Only signed-in people call
 * them (the article page and the editor's preview both need a session), and an issue's article list is kept for a
 * minute, because working it out reads every author's plan and the NexBoard issue manifests.
 */

const ISSUE_TTL_MS = 60_000;
const issueCache = new Map<string, { at: number; rows: Promise<IssueArticleRow[]> }>();

async function signedIn(): Promise<boolean> {
  const session = await auth();
  return Boolean(session?.user?.id);
}

const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 100;

export async function getMagazinePlacement(articleId: string) {
  if (!validId(articleId) || !(await signedIn())) return null;
  return getPlacement(articleId);
}

export interface MagazineView {
  placement: MagazinePlacement;
  issueArticles: IssueArticleRow[];
}

/** Placement plus every real article in that issue, so neighbouring pages can show real content. */
export async function getMagazineView(articleId: string): Promise<MagazineView | null> {
  if (!validId(articleId) || !(await signedIn())) return null;
  const placement = await getPlacement(articleId);
  if (!placement) return null;
  const key = JSON.stringify(placement.issue);
  const hit = issueCache.get(key);
  let rows: Promise<IssueArticleRow[]>;
  if (hit && Date.now() - hit.at < ISSUE_TTL_MS) rows = hit.rows;
  else {
    rows = listIssueArticles(placement.issue);
    issueCache.set(key, { at: Date.now(), rows });
    rows.catch(() => issueCache.delete(key));
    if (issueCache.size > 200) issueCache.delete(issueCache.keys().next().value as string);
  }
  return { placement, issueArticles: await rows };
}