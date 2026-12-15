import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkArticleAgainstPaper, normalizeText, sameJson } from "./publishCheck";

const html =
  '<section><h2>Introduction</h2><p>Coastal erosion &amp; sea-level rise affect 40% of towns.</p>' +
  '<figure class="paper-figure"><img src="https://cdn.example/fig1.png" alt="Map"><figcaption>Figure 1. Study area</figcaption></figure>' +
  '<p>See <a href="https://doi.org/10.1/abc">the survey</a>.<sup><a href="#fn1">1</a></sup></p></section>';

const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const doc = (content: unknown[]) => JSON.stringify({ type: "doc", content });
const good = [
  { type: "heading", attrs: { level: 2 }, content: [text("Introduction")] },
  { type: "paragraph", content: [text("Coastal erosion & sea-level rise affect 40% of towns.")] },
  { type: "image", attrs: { src: "https://cdn.example/fig1.png", alt: "Map", caption: "Figure 1. Study area" } },
  {
    type: "paragraph",
    content: [text("See "), text("the survey", [{ type: "link", attrs: { href: "https://doi.org/10.1/abc" } }]), text("."), text("1", [{ type: "superscript" }, { type: "link", attrs: { href: "#fn1" } }])],
  },
];

describe("sending a paper to publishing", () => {
  it("accepts the article converted from the stored paper", () => {
    assert.deepEqual(checkArticleAgainstPaper(doc(good), html), { ok: true });
  });

  it("refuses added or changed words", () => {
    const tampered = structuredClone(good);
    tampered[1].content = [text("Coastal erosion & sea-level rise affect 90% of towns. Buy now.")];
    assert.deepEqual(checkArticleAgainstPaper(doc(tampered), html), { ok: false, reason: "text" });
  });

  it("refuses large deletions but tolerates a converter dropping a little", () => {
    const long = `<p>${"word ".repeat(400)}</p><p>x</p>`;
    const slight = doc([{ type: "paragraph", content: [text("word ".repeat(400))] }]);
    assert.equal(checkArticleAgainstPaper(slight, long).ok, true);
    const half = doc([{ type: "paragraph", content: [text("word ".repeat(200))] }]);
    assert.deepEqual(checkArticleAgainstPaper(half, long), { ok: false, reason: "text" });
  });

  it("refuses images and links the paper doesn't have", () => {
    const img = structuredClone(good);
    (img[2] as { attrs: { src: string } }).attrs.src = "https://evil.example/x.png";
    assert.deepEqual(checkArticleAgainstPaper(doc(img), html), { ok: false, reason: "image" });
    const link = structuredClone(good);
    (link[3].content![1] as { marks: { attrs: { href: string } }[] }).marks[0].attrs.href = "https://evil.example";
    assert.deepEqual(checkArticleAgainstPaper(doc(link), html), { ok: false, reason: "link" });
  });

  it("refuses something that isn't an editor document", () => {
    assert.deepEqual(checkArticleAgainstPaper("not json", html), { ok: false, reason: "unreadable" });
    assert.deepEqual(checkArticleAgainstPaper(JSON.stringify({ type: "paragraph" }), html), { ok: false, reason: "unreadable" });
  });

  it("compares letters and digits only", () => {
    assert.equal(normalizeText("Sea-level  rise, 40%!"), "sealevelrise40");
  });
});

describe("noticing a real change", () => {
  it("ignores key order, as Postgres jsonb reorders keys", () => {
    assert.equal(sameJson([{ id: "a", heading: "H", html: "<p>x</p>" }], [{ html: "<p>x</p>", id: "a", heading: "H" }]), true);
    assert.equal(sameJson([{ id: "a", html: "<p>x</p>" }], [{ id: "a", html: "<p>y</p>" }]), false);
    assert.equal(sameJson(["a", "b"], ["b", "a"]), false);
    assert.equal(sameJson({ a: 1 }, { b: 1 }), false);
  });
});
