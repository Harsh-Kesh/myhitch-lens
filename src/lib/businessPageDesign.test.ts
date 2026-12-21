import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_STYLE, DEFAULT_THEME, MAX_BLOCKS, newBlock, newFreeBlock, parseDesign, parseInline, safeLink, starterDesign, submitProblems, TEMPLATES } from "./businessPageDesign";

const OWN = "https://example.supabase.co/storage/v1/object/public/media/";
const own = (u: string) => u.startsWith(OWN) || u.startsWith("/uploads/");

test("anything the browser sends becomes a page that renders", () => {
  for (const raw of [null, undefined, 42, "x", [], { theme: "no", blocks: "no" }]) {
    const d = parseDesign(raw, own);
    assert.equal(d.version, 1);
    assert.deepEqual(d.theme, DEFAULT_THEME);
    assert.deepEqual(d.blocks, []);
  }
});

test("colours must be #rrggbb and fonts must be offered ones", () => {
  const d = parseDesign({ theme: { background: "red", text: "#ABCDEF", accent: "#12345", headingFont: "comic", bodyFont: "lora", overlay: 500, padding: "huge" } }, own);
  assert.equal(d.theme.background, DEFAULT_THEME.background);
  assert.equal(d.theme.text, "#abcdef");
  assert.equal(d.theme.accent, DEFAULT_THEME.accent);
  assert.equal(d.theme.headingFont, DEFAULT_THEME.headingFont);
  assert.equal(d.theme.bodyFont, "lora");
  assert.equal(d.theme.overlay, 90);
  assert.equal(d.theme.padding, "normal");
});

test("images must be files uploaded to Lens", () => {
  const d = parseDesign(
    {
      theme: { backgroundImage: "https://evil.example/x.png" },
      blocks: [
        { id: "a", type: "image", url: `${OWN}u/1.png` },
        { id: "b", type: "image", url: "https://evil.example/x.png" },
        { id: "c", type: "gallery", urls: [`${OWN}1.png`, "javascript:alert(1)", "/uploads/2.png", `${OWN}3.png`, `${OWN}4.png`, `${OWN}5.png`] },
      ],
    },
    own,
  );
  assert.equal(d.theme.backgroundImage, null);
  assert.equal(d.blocks[0].type === "image" && d.blocks[0].url, `${OWN}u/1.png`);
  assert.equal(d.blocks[1].type === "image" && d.blocks[1].url, null);
  assert.deepEqual(d.blocks[2].type === "gallery" && d.blocks[2].urls, [`${OWN}1.png`, "/uploads/2.png", `${OWN}3.png`, `${OWN}4.png`]);
});

test("links a reader can follow: http(s), mailto and tel only", () => {
  assert.equal(safeLink("https://acme.com.au/about"), "https://acme.com.au/about");
  assert.equal(safeLink("mailto:hello@acme.com.au"), "mailto:hello@acme.com.au");
  assert.equal(safeLink("tel:+61 2 9999 0000"), "tel:+61 2 9999 0000");
  assert.equal(safeLink("javascript:alert(1)"), "");
  assert.equal(safeLink("data:text/html,hi"), "");
  assert.equal(safeLink("https://"), "");
  assert.equal(safeLink("ftp://acme.com"), "");
});

test("unknown blocks and fields are dropped, text is cut, ids are unique", () => {
  const d = parseDesign(
    {
      blocks: [
        { id: "x", type: "script", text: "<script>" },
        { id: "h", type: "heading", text: "A".repeat(500), size: "giant", align: "middle", color: "#FF0000", onclick: "x" },
        { id: "h", type: "text", text: "dup id\u0000" },
        { id: "q", type: "stats", items: [{ value: "1", label: "a" }, {}, {}, {}, {}, {}] },
      ],
    },
    own,
  );
  assert.equal(d.blocks.length, 3);
  const h = d.blocks[0];
  assert.ok(h.type === "heading");
  assert.equal(h.text.length, 160);
  assert.equal(h.size, "lg");
  assert.equal(h.align, "left");
  assert.equal(h.color, "#ff0000");
  assert.ok(!("onclick" in h));
  assert.notEqual(d.blocks[1].id, "h");
  assert.equal(d.blocks[1].type === "text" && d.blocks[1].text, "dup id");
  assert.equal(d.blocks[2].type === "stats" && d.blocks[2].items.length, 4);
});

test("at most MAX_BLOCKS blocks are kept", () => {
  const d = parseDesign({ blocks: Array.from({ length: MAX_BLOCKS + 10 }, () => ({ type: "divider" })) }, own);
  assert.equal(d.blocks.length, MAX_BLOCKS);
});

test("a contact block keeps only a real email and phone characters", () => {
  const d = parseDesign({ blocks: [{ type: "contact", email: "not an email", phone: "+61 (2) 9999-0000<b>", website: "acme" }] }, own);
  const c = d.blocks[0];
  assert.ok(c.type === "contact");
  assert.equal(c.email, "");
  assert.equal(c.phone, "+61 (2) 9999-0000");
  assert.equal(c.website, "");
});

test("every template and new block survives the server check unchanged", () => {
  for (const t of TEMPLATES) {
    const d = t.build("Acme");
    assert.deepEqual(parseDesign(JSON.parse(JSON.stringify(d)), own), d, t.key);
  }
  const all = (["heading", "text", "logo", "stats", "list", "quote", "contact", "divider", "spacer", "gallery"] as const).map(newBlock);
  assert.equal(parseDesign({ blocks: all }, own).blocks.length, all.length);
});

test("a page can be sent to MYHitch only when it has content and working buttons", () => {
  assert.ok(submitProblems(parseDesign({ blocks: [] }, own)).length);
  assert.ok(submitProblems(parseDesign({ blocks: [{ type: "divider" }] }, own)).length);
  assert.ok(submitProblems(parseDesign({ blocks: [{ type: "heading", text: "Hi" }, { type: "button", label: "Go", url: "javascript:x" }] }, own)).length);
  assert.deepEqual(submitProblems(parseDesign({ blocks: [{ type: "heading", text: "Hi" }, { type: "button", label: "Go", url: "https://acme.com" }] }, own)), []);
  // The starter has image blocks with no image yet, so it isn't ready as it is.
  assert.ok(submitProblems(starterDesign("Acme")).length);
});

test("pages saved before the box style existed still load the same", () => {
  const d = parseDesign(
    {
      theme: { background: "#ffffff" },
      blocks: [
        { id: "b", type: "button", label: "Go", url: "https://acme.com.au", align: "left", style: "outline" },
        { id: "l", type: "list", items: ["a"], style: "number" },
        { id: "t", type: "text", text: "hi", size: "md", align: "left" },
      ],
    },
    own,
  );
  const [b, l, t] = d.blocks;
  assert.ok(b.type === "button" && b.look === "outline");
  assert.ok(l.type === "list" && l.look === "number");
  assert.ok(t.type === "text" && t.columns === 1 && t.dropCap === false);
  for (const block of d.blocks) {
    assert.equal(block.hidden, false);
    assert.deepEqual(block.style, DEFAULT_STYLE);
  }
  assert.equal(d.theme.backgroundStyle, "solid");
  assert.equal(d.theme.gap, "normal");
});

test("a block's box style is checked like everything else", () => {
  const d = parseDesign(
    { blocks: [{ id: "a", type: "divider", hidden: true, style: { width: "half", background: "#ABCDEF", textColor: "blue", padding: "huge", radius: "lg", border: "yes", shadow: true } }] },
    own,
  );
  assert.deepEqual(d.blocks[0].style, { width: "half", free: null, background: "#abcdef", textColor: null, padding: "none", radius: "lg", border: false, shadow: true });
  assert.equal(d.blocks[0].hidden, true);
});

test("new blocks keep only safe links and own images", () => {
  const d = parseDesign(
    {
      blocks: [
        { id: "s", type: "social", links: [{ network: "linkedin", url: "javascript:alert(1)" }, { network: "myspace", url: "https://acme.com.au" }] },
        { id: "q", type: "qr", url: "data:text/html,x" },
        { id: "v", type: "video", url: "https://youtube.com/watch?v=1", poster: "https://evil.example/p.png" },
        { id: "c", type: "cards", items: [{ title: "A", text: "B", url: `${OWN}c.png` }, { title: "X", url: "https://evil.example/x.png" }] },
        { id: "h", type: "hero", url: `${OWN}h.png`, overlay: 400, overlayColor: "black" },
      ],
    },
    own,
  );
  const [s, q, v, c, h] = d.blocks;
  assert.ok(s.type === "social");
  assert.deepEqual(s.links, [{ network: "linkedin", url: "" }, { network: "website", url: "https://acme.com.au/" }]);
  assert.ok(q.type === "qr" && q.url === "");
  assert.ok(v.type === "video" && v.url === "https://youtube.com/watch?v=1" && v.poster === null);
  assert.ok(c.type === "cards" && c.items[0].url === `${OWN}c.png` && c.items[1].url === null && c.items[1].text === "");
  assert.ok(h.type === "hero" && h.overlay === 90 && h.overlayColor === "#000000");
});

test("inline formatting: bold, italic and only safe links", () => {
  assert.deepEqual(parseInline("We **build** *fast* [sites](https://acme.com.au) and [bad](javascript:alert(1))."), [
    { kind: "text", text: "We " },
    { kind: "bold", text: "build" },
    { kind: "text", text: " " },
    { kind: "italic", text: "fast" },
    { kind: "text", text: " " },
    { kind: "link", text: "sites", href: "https://acme.com.au/" },
    { kind: "text", text: " and " },
    { kind: "text", text: "bad" },
    { kind: "text", text: ")." },
  ]);
  assert.deepEqual(parseInline("plain"), [{ kind: "text", text: "plain" }]);
});

test("hidden blocks don't count towards sending the page", () => {
  const heading = { ...newBlock("heading"), hidden: true };
  assert.ok(submitProblems({ version: 1, theme: DEFAULT_THEME, blocks: [heading] }).some((p) => p.includes("empty")));
  const qr = newBlock("qr");
  assert.ok(submitProblems({ version: 1, theme: DEFAULT_THEME, blocks: [newBlock("heading"), qr] }).some((p) => p.includes("QR")));
});

test("a free block keeps a position on the page, kept within sensible bounds", () => {
  const d = parseDesign(
    {
      blocks: [
        { id: "a", type: "text", text: "x", style: { free: { x: 120.4, y: 99999, w: 5, h: "tall", rotate: 400 } } },
        { id: "b", type: "image", style: { free: { x: 10, y: 20, w: 300, h: 200, rotate: -15 } } },
        { id: "c", type: "shape", shape: "star", color: "red", opacity: 0 },
      ],
    },
    own,
  );
  assert.deepEqual(d.blocks[0].style.free, { x: 120, y: 1123, w: 24, h: 200, rotate: 180 });
  assert.deepEqual(d.blocks[1].style.free, { x: 10, y: 20, w: 300, h: 200, rotate: -15 });
  const c = d.blocks[2];
  assert.ok(c.type === "shape" && c.shape === "rect" && c.color === "#1fa2d6" && c.opacity === 10);
  const free = newFreeBlock("image");
  assert.ok(free.style.free && free.style.free.h === 240);
  assert.deepEqual(parseDesign({ blocks: [free] }, own).blocks[0].style.free, free.style.free);
});

// ---- Several pages in one issue ----

import { copyPage, MAX_PAGES, pagesProblems, parsePages, storedPages } from "./businessPageDesign";

test("a page saved before several pages were allowed reads as one page", () => {
  const old = starterDesign("Acme");
  const pages = parsePages(old, own);
  assert.equal(pages.length, 1);
  assert.deepEqual(pages[0], parseDesign(old, own));
});

test("pages come stored as { pages } or sent as a list, and there are at most MAX_PAGES", () => {
  const one = starterDesign("Acme");
  const six = Array.from({ length: 6 }, () => one);
  assert.equal(parsePages(six, own).length, MAX_PAGES);
  assert.equal(parsePages({ pages: six }, own).length, MAX_PAGES);
  assert.equal(parsePages(storedPages(parsePages([one, one], own)), own).length, 2);
  assert.equal(storedPages(parsePages(six, own)).pages.length, MAX_PAGES);
});

test("an empty list still gives one page, and junk pages become blank ones", () => {
  assert.equal(parsePages([], own).length, 1);
  assert.equal(parsePages({ pages: [] }, own).length, 1);
  const pages = parsePages([42, null], own);
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[1].blocks, []);
});

test("each page must be ready to send, and problems say which page", () => {
  const good = { version: 1, theme: DEFAULT_THEME, blocks: [{ ...newBlock("heading"), text: "Acme" }] } as ReturnType<typeof parseDesign>;
  const empty = parseDesign({}, own);
  assert.deepEqual(submitProblems(good), []);
  assert.deepEqual(pagesProblems([good]), submitProblems(good));
  assert.deepEqual(pagesProblems([empty]), submitProblems(empty));
  assert.deepEqual(pagesProblems([good, good]), []);
  const problems = pagesProblems([good, empty]);
  assert.ok(problems.length > 0);
  assert.ok(problems.every((p) => p.startsWith("Page 2: ")));
});

test("a copied page has new block ids and doesn't share anything with the original", () => {
  const page = parseDesign(starterDesign("Acme"), own);
  const copy = copyPage(page);
  assert.equal(copy.blocks.length, page.blocks.length);
  const ids = new Set(page.blocks.map((b) => b.id));
  assert.ok(copy.blocks.every((b) => !ids.has(b.id)));
  copy.theme.background = "#000000";
  assert.notEqual(page.theme.background, "#000000");
});
