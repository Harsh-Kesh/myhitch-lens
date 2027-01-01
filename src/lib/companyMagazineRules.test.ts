import assert from "node:assert/strict";
import { test } from "node:test";

import { COVER_TEMPLATES, isFullPagePicture, newBlock, PAGE_HEIGHT, PAGE_WIDTH, parsePages, uploadedPage } from "./businessPageDesign";
import { copyIssue, issueProblems, issueState, magazineFooter, MAX_OWN_PAGES, monthHasCome, monthsToStart, pageSizedImages, slugOf, starterIssue } from "./companyMagazineRules";

const own = (u: string) => u.startsWith("/uploads/");

test("an issue can have far more than the shared magazine's four pages, and they survive saving", () => {
  const pages = Array.from({ length: 120 }, (_, i) => uploadedPage(`/uploads/p${i}.jpg`, `Page ${i}`));
  const parsed = parsePages(JSON.parse(JSON.stringify(pages)), own, MAX_OWN_PAGES);
  assert.equal(parsed.length, 120);
  assert.deepEqual(parsed, pages);
  assert.equal(parsePages(pages, own).length, 4);
});

test("an uploaded page fills the sheet, and only then does the footer strip go", () => {
  const [page] = parsePages([uploadedPage("/uploads/a.jpg", "A")], own, 10);
  assert.ok(isFullPagePicture(page));
  assert.deepEqual(pageSizedImages(page), ["/uploads/a.jpg"]);
  assert.equal(magazineFooter("Mag", "January 2027", page, 3), null);
  const plain = { ...page, blocks: [newBlock("text")] };
  assert.deepEqual(magazineFooter("Mag", "January 2027", plain, 3), { left: "Mag", right: "January 2027 · 4" });
  assert.equal(magazineFooter("Mag", "January 2027", plain, 0), null);
});

test("pictures that fill most of a page are read for the check; small ones aren't", () => {
  const page = uploadedPage("/uploads/a.jpg", "A");
  const free = page.blocks[0].style.free!;
  const small = { ...page, blocks: [{ ...page.blocks[0], style: { ...page.blocks[0].style, free: { ...free, w: PAGE_WIDTH / 2, h: PAGE_HEIGHT / 2 } } }] };
  assert.deepEqual(pageSizedImages(small), []);
  assert.deepEqual(pageSizedImages({ ...small, theme: { ...page.theme, backgroundImage: "/uploads/b.jpg" } }), ["/uploads/b.jpg"]);
  assert.deepEqual(pageSizedImages({ ...page, blocks: [{ ...page.blocks[0], hidden: true }] }), []);
});

test("one issue a month: this month and the next two, never one that exists", () => {
  assert.deepEqual(monthsToStart("2026-12", []), ["2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(monthsToStart("2027-01", ["2027-01", "2026-12"]), ["2027-02", "2027-03"]);
  assert.ok(monthHasCome("2026-12", "2027-01"));
  assert.ok(monthHasCome("2027-01", "2027-01"));
  assert.ok(!monthHasCome("2027-02", "2027-01"));
});

test("where an issue is: readers keep the published version while a new one is made and checked", () => {
  const t = (n: number) => new Date(Date.UTC(2027, 0, n));
  const at = (status: Parameters<typeof issueState>[0]["status"], reviewed: number | null, live: number | null, down: number | null = null) =>
    issueState({ status, reviewedAt: reviewed ? t(reviewed) : null, liveAt: live ? t(live) : null, takenDownAt: down ? t(down) : null });
  assert.deepEqual(at("draft", null, null), { state: "draft", online: false });
  assert.deepEqual(at("approved", 2, null), { state: "approved", online: false });
  assert.deepEqual(at("approved", 2, 3), { state: "live", online: true });
  assert.deepEqual(at("draft", 2, 3), { state: "draft", online: true });
  assert.deepEqual(at("submitted", 2, 3), { state: "submitted", online: true });
  assert.deepEqual(at("approved", 5, 3), { state: "approved", online: true }); // the new version isn't out yet
  assert.deepEqual(at("changes_requested", 6, 3, 6), { state: "changes_requested", online: false });
});

test("what stops an issue being sent names the page", () => {
  const good = { ...uploadedPage("/uploads/a.jpg", "A") };
  assert.deepEqual(issueProblems("January", [good, good]), []);
  assert.deepEqual(issueProblems(" ", [good]), ["Give this issue a title.", "Add at least one page after the cover."]);
  const empty = { ...good, blocks: [] };
  assert.ok(issueProblems("January", [empty, good, empty]).every((p, i) => p.startsWith(i ? "Page 3: " : "Cover: ")));
});

test("starters and copies", () => {
  const start = starterIssue("ABC Monthly");
  assert.equal(start.length, 2);
  for (const t of COVER_TEMPLATES) assert.equal(parsePages([t.build("ABC")], own)[0].blocks.length, t.build("ABC").blocks.length);
  const copy = copyIssue(start);
  assert.notEqual(copy[0].blocks[0].id, start[0].blocks[0].id);
});

test("addresses", () => {
  assert.equal(slugOf("  MYHitch Monthly! "), "myhitch-monthly");
  assert.equal(slugOf("Café & Co"), "cafe-co");
  assert.equal(slugOf("සඟරාව"), "magazine");
});
