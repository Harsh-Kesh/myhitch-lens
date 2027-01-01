/**
 * The rules of a company's own magazine that need no database (lib/companyMagazine.ts does the rest): which months it
 * may make, where an issue is, what stops it being sent, and what MYHitch's checks read.
 */

import type { BusinessPageStatus } from "../generated/prisma/client";

import { copyPage, COVER_TEMPLATES, DEFAULT_THEME, DESIGN_VERSION, isFullPagePicture, newBlock, PAGE_HEIGHT, PAGE_WIDTH, submitProblems, type PageDesign } from "./businessPageDesign";

/**
 * Companies choose how many pages an issue has. This only stops a broken or hostile request from filling the database;
 * no real issue comes near it.
 */
export const MAX_OWN_PAGES = 500;

/** The most a saved issue's design may weigh. Pictures are stored apart, so this is words and layout only. */
export const MAX_DESIGN_BYTES = 8 * 1024 * 1024;

/** How many months ahead of this one an issue may be prepared. */
export const MONTHS_AHEAD = 2;

/** MYHitch's checks in NexBoard send back a page with fewer words than this (its rule "pages_filled"). */
export const REVIEW_MIN_WORDS = 25;

export const MAX_TITLE = 120;

/** What is stored for an issue: in `design` while it is made, in `published` once readers can see it. */
export interface IssueDesign {
  title: string;
  /** The magazine's name as MYHitch reviews it; set when the issue is sent. */
  name?: string;
  /** The cover first, then the inside pages. */
  pages: PageDesign[];
}

export const cleanLine = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export const pageName = (i: number) => (i === 0 ? "Cover" : `Page ${i + 1}`);

/** The strip at the foot of a page: none on the cover or under a picture that fills the page. */
export const magazineFooter = (name: string, label: string, page: PageDesign, i: number) => (i === 0 || isFullPagePicture(page) ? null : { left: name, right: `${label} · ${i + 1}` });

/** "myhitch-monthly" for "MYHitch Monthly!"; "magazine" when nothing usable is left. */
export function slugOf(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return s || "magazine";
}

/** The months a new issue can be started for: this one and the next few, without those that have one. */
export function monthsToStart(thisMonth: string, taken: string[]): string[] {
  const [y, m] = thisMonth.split("-").map(Number);
  const months = Array.from({ length: MONTHS_AHEAD + 1 }, (_, i) => new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7));
  return months.filter((x) => !taken.includes(x));
}

/** An issue comes out in its own month or later, never before it: that keeps the magazine to one issue a month. */
export const monthHasCome = (month: string, thisMonth: string) => month <= thisMonth;

/**
 * Where an issue is, for its company:
 *  - draft, submitted, changes_requested: the version being worked on;
 *  - approved: MYHitch said yes and it can be published;
 *  - live: what readers see is exactly this version.
 * `online` says whether readers can open the issue now (perhaps an earlier version of it).
 */
export function issueState(i: { status: BusinessPageStatus; reviewedAt: Date | null; liveAt: Date | null; takenDownAt: Date | null }): { state: BusinessPageStatus | "live"; online: boolean } {
  const online = !!i.liveAt && !i.takenDownAt;
  const current = online && i.status === "approved" && (!i.reviewedAt || i.liveAt! >= i.reviewedAt);
  return { state: current ? "live" : i.status, online };
}

/** What stops an issue being sent to MYHitch, page by page. */
export function issueProblems(title: string, pages: PageDesign[]): string[] {
  const problems: string[] = [];
  if (!title.trim()) problems.push("Give this issue a title.");
  if (pages.length < 2) problems.push("Add at least one page after the cover.");
  return [...problems, ...pages.flatMap((p, i) => submitProblems(p).map((x) => `${pageName(i)}: ${x}`))];
}

/** The cover and one page to start an issue from. */
export function starterIssue(magazineName: string): PageDesign[] {
  const heading = { ...newBlock("heading"), text: "Your first headline" };
  return [
    COVER_TEMPLATES.find((t) => t.key === "cover-classic")!.build(magazineName),
    { version: DESIGN_VERSION, theme: { ...DEFAULT_THEME }, blocks: [heading, newBlock("text")] },
  ];
}

/** A new issue that starts as a copy of an earlier one. */
export const copyIssue = (pages: PageDesign[]) => pages.map(copyPage);

/** Pictures that fill most of a page, where the page's words may be inside the picture. */
export function pageSizedImages(page: PageDesign): string[] {
  const half = (PAGE_WIDTH * PAGE_HEIGHT) / 2;
  const urls = page.blocks.flatMap((b) => (b.type === "image" && !b.hidden && b.url && b.style.free && b.style.free.w * (b.style.free.h ?? 0) >= half ? [b.url] : []));
  if (page.theme.backgroundImage) urls.push(page.theme.backgroundImage);
  return [...new Set(urls)];
}

export const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
