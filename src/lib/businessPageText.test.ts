import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_THEME, newBlock, type PageDesign } from "./businessPageDesign";
import { keepSentences, pageFromCopy } from "./businessPageDraft";
import { applyFix, applyTextChanges, pagePlainText, pageTextFields } from "./businessPageText";

function page(): PageDesign {
  return {
    version: 1,
    theme: DEFAULT_THEME,
    blocks: [
      { ...newBlock("heading"), id: "h", text: "Built for **what** comes next" },
      { ...newBlock("cards"), id: "c", items: [{ title: "Fast", text: "We reply in a day.", url: null }] },
      { ...newBlock("list"), id: "l", items: ["One", "Two"] },
      { ...newBlock("button"), id: "b", label: "Call us", url: "https://example.com" },
      { ...newBlock("contact"), id: "k", website: "https://example.com", email: "hi@example.com", phone: "", address: "1 Main St" },
      { ...newBlock("text"), id: "x", text: "Hidden words", hidden: true },
    ],
  };
}

test("the words on a page are listed field by field, never links, contact details or hidden blocks", () => {
  const fields = pageTextFields(page());
  assert.deepEqual(
    fields.map((f) => f.key),
    ["h/text", "c/items/0/title", "c/items/0/text", "l/items/0", "l/items/1", "b/label"],
  );
  assert.equal(fields[1].label, "Card 1 title");
  assert.ok(!fields.some((f) => f.text.includes("example.com") || f.text === "Hidden words"));
});

test("plain text drops the bold, italic and link marks", () => {
  const p = page();
  p.blocks[0] = { ...newBlock("heading"), id: "h", text: "A **bold** and *italic* [link](https://x.com)" };
  assert.ok(pagePlainText([p]).startsWith("A bold and italic link"));
});

test("changes go back into the right fields, cut to their limit, and unknown keys are ignored", () => {
  const p = page();
  const next = applyTextChanges(p, { "h/text": "Neuer Titel", "c/items/0/text": "x".repeat(900), "l/items/1": "Zwei", "nope/text": "?", "b/url": "https://evil" });
  assert.notEqual(next, p);
  const fields = Object.fromEntries(pageTextFields(next).map((f) => [f.key, f.text]));
  assert.equal(fields["h/text"], "Neuer Titel");
  assert.equal(fields["c/items/0/text"].length, 400);
  assert.equal(fields["l/items/1"], "Zwei");
  assert.equal((next.blocks[3] as { url: string }).url, "https://example.com");
  // the original page is untouched
  assert.equal(pageTextFields(p)[0].text, "Built for **what** comes next");
  assert.equal(applyTextChanges(p, {}), p);
});

test("a writing fix replaces the first match, and says when the text is gone", () => {
  const fixed = applyFix(page(), "reply in a day", "reply within a day");
  assert.ok(fixed);
  assert.equal(pageTextFields(fixed).find((f) => f.key === "c/items/0/text")?.text, "We reply within a day.");
  assert.equal(applyFix(page(), "not on the page", "x"), null);
  assert.equal(applyFix(page(), "", "x"), null);
});

test("a page written by the AI only gets the parts it filled in", () => {
  const full = pageFromCopy(
    {
      label: "Architecture",
      heading: "Homes that use less",
      body: "Body.",
      highlights: [{ title: "Design", text: "Good design." }],
      stats: [{ value: "300+", label: "Homes" }],
      callout: { heading: "Talk to us", text: "Book a meeting.", buttonLabel: "Book now" },
    },
    DEFAULT_THEME,
  );
  assert.deepEqual(
    full.blocks.map((b) => b.type),
    ["label", "heading", "text", "stats", "cards", "callout"],
  );
  assert.equal(new Set(full.blocks.map((b) => b.id)).size, full.blocks.length);

  const bare = pageFromCopy({ label: "", heading: "H", body: "B", highlights: [], stats: [], callout: { heading: "", text: "", buttonLabel: "" } }, DEFAULT_THEME);
  assert.deepEqual(
    bare.blocks.map((b) => b.type),
    ["heading", "text"],
  );
  assert.notEqual(bare.theme, DEFAULT_THEME);

  // Roomy spacing would push the page past the bottom, so the AI's page uses normal spacing.
  const roomy = pageFromCopy({ label: "", heading: "H", body: "B", highlights: [], stats: [], callout: { heading: "", text: "", buttonLabel: "" } }, { ...DEFAULT_THEME, padding: "roomy", gap: "airy" });
  assert.equal(roomy.theme.padding, "normal");
  assert.equal(roomy.theme.gap, "normal");
});

test("a story too long for the page is cut to whole sentences, keeping its paragraphs", () => {
  const text = "One two three. Four five six.\n\nSeven eight. Nine ten eleven twelve.";
  assert.equal(keepSentences(text, 100), "One two three. Four five six.\n\nSeven eight. Nine ten eleven twelve.");
  assert.equal(keepSentences(text, 8), "One two three. Four five six.\n\nSeven eight.");
  assert.equal(keepSentences(text, 5), "One two three.");
  // The first sentence stays even when it is longer than the limit.
  assert.equal(keepSentences(text, 1), "One two three.");
});

test("the page's plain text keeps each key number's value with its label", () => {
  const p: PageDesign = {
    ...page(),
    blocks: [{ ...newBlock("stats"), id: "s", items: [{ value: "2012", label: "Year founded" }, { value: "", label: "Clients" }] }],
  };
  const text = pagePlainText([p]);
  assert.match(text, /2012 Year founded/);
  assert.match(text, /(^|\n)Clients/);
});
