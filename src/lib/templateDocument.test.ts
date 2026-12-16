import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { blocksOf } from "./articleBlocks";
import { findPlaceholders } from "./preSubmitCheck";
import {
  canonicalJson,
  documentContent,
  leftoverPlaceholders,
  missingRequiredHeadings,
  parseTemplateDocument,
  pickerTemplateOf,
  requiredHeadings,
  templateViewOf,
  type TemplateDocument,
} from "./templateDocument";
import { articleJsonToText } from "./writingCheck";

// The contract's example: version 1 of Business & Professional as NexBoard first sends it.
const example = () => ({
  id: "business_professional",
  version: 1,
  name: "Business & Professional",
  description: "Industry insights, analysis and professional commentary.",
  contentType: "Report",
  blocks: [
    { key: "summary", heading: "Executive summary", kind: "text", placeholder: "[Your summary: situation, insight, advice]", required: true, boxed: false },
    { key: "insights", heading: "Key insights", kind: "bullets", items: ["[Add insight 1]", "[Add insight 2]", "[Add insight 3]"], required: true, boxed: false },
    { key: "data", heading: "Data and charts", kind: "text", placeholder: "[Add a chart or table, with its source]", required: false, boxed: false },
    { key: "recommendations", heading: "Recommendations", kind: "numbered", items: ["[Add recommendation 1]", "[Add recommendation 2]"], required: true, boxed: false },
  ] as Record<string, unknown>[],
  look: {
    headingFont: "Outfit",
    bodyFont: "Inter",
    accent: "#2DA4DF",
    headingColor: "#0F172A",
    boxBackground: "#DDF5FF",
    coverLayout: "inset",
    headingStyle: "plain",
    bodyWidth: "standard",
    dropCap: false,
    quoteStyle: "line",
  } as Record<string, unknown>,
  approvedAt: "2026-12-20T04:00:00.000Z",
} as Record<string, unknown> & { blocks: Record<string, unknown>[]; look: Record<string, unknown> });

const problemsOf = (raw: unknown) => {
  const r = parseTemplateDocument(raw);
  return r.ok ? [] : r.problems;
};

describe("template documents from NexBoard", () => {
  it("accepts the contract's example", () => {
    assert.deepEqual(problemsOf(example()), []);
  });

  it("refuses a body that is not an object", () => {
    assert.ok(problemsOf(null).length > 0);
    assert.ok(problemsOf([]).length > 0);
  });

  it("lists every broken rule at once", () => {
    const doc = example();
    doc.id = "Bad Id";
    doc.version = 0;
    doc.contentType = "Poem";
    doc.look.accent = "#2da4df"; // lower case is not on the list
    const problems = problemsOf(doc);
    assert.ok(problems.length >= 4, problems.join("\n"));
    assert.ok(problems.some((p) => p.startsWith("id ")));
    assert.ok(problems.some((p) => p.startsWith("version ")));
    assert.ok(problems.some((p) => p.startsWith("contentType ")));
    assert.ok(problems.some((p) => p.startsWith("look.accent ")));
  });

  it("refuses markup and over-long text", () => {
    const doc = example();
    doc.name = "<script>alert(1)</script>";
    doc.description = "x".repeat(201);
    const problems = problemsOf(doc);
    assert.ok(problems.some((p) => p.startsWith("name ")));
    assert.ok(problems.some((p) => p.startsWith("description ")));
  });

  it("checks placeholders the way findPlaceholders does", () => {
    const ok = ["[Add a cover image with the image button]", "[Your abstract, about 150-250 words]", `[Add ${"x".repeat(39)}]`];
    for (const placeholder of ok) {
      const doc = example();
      doc.blocks[0].placeholder = placeholder;
      assert.deepEqual(problemsOf(doc), [], placeholder);
      assert.ok(findPlaceholders(placeholder).length > 0, `findPlaceholders misses ${placeholder}`);
    }
    for (const placeholder of ["Add a summary", "[Write a summary]", `[Add ${"x".repeat(40)}]`, "[Add a [nested] one]", "[Add one] more"]) {
      const doc = example();
      doc.blocks[0].placeholder = placeholder;
      assert.ok(problemsOf(doc).length > 0, `accepted ${placeholder}`);
    }
  });

  it("keeps items for lists and placeholders for everything else", () => {
    const listWithPlaceholder = example();
    listWithPlaceholder.blocks[1].placeholder = "[Add insight]";
    assert.ok(problemsOf(listWithPlaceholder).length > 0);

    const textWithItems = example();
    textWithItems.blocks[0].items = ["[Add one]"];
    assert.ok(problemsOf(textWithItems).length > 0);

    const tooMany = example();
    tooMany.blocks[1].items = Array.from({ length: 11 }, (_, i) => `[Add insight ${i}]`);
    assert.ok(problemsOf(tooMany).length > 0);
  });

  it("needs unique keys, a heading on required blocks, and the cover first as an image", () => {
    const dupe = example();
    dupe.blocks[1].key = "summary";
    assert.ok(problemsOf(dupe).some((p) => p.includes("unique")));

    const required = example();
    required.blocks[0].heading = null;
    assert.ok(problemsOf(required).some((p) => p.includes("needs a heading")));

    const coverLate = example();
    coverLate.blocks.push({ key: "cover", heading: null, kind: "image", placeholder: "[Add a cover image]", required: false, boxed: false });
    assert.ok(problemsOf(coverLate).some((p) => p.includes("first block")));

    const coverText = example();
    coverText.blocks.unshift({ key: "cover", heading: null, kind: "text", placeholder: "[Add a cover image]", required: false, boxed: false });
    assert.ok(problemsOf(coverText).some((p) => p.includes('kind "image"')));

    const tooMany = example();
    tooMany.blocks = Array.from({ length: 21 }, (_, i) => ({ key: `b${i}`, heading: null, kind: "text", placeholder: "[Add text]", required: false, boxed: false }));
    assert.ok(problemsOf(tooMany).some((p) => p.startsWith("blocks ")));
  });

  it("needs every look field and an ISO approval time", () => {
    const doc = example();
    delete doc.look.quoteStyle;
    doc.approvedAt = "20 Dec 2026";
    const problems = problemsOf(doc);
    assert.ok(problems.some((p) => p.startsWith("look.quoteStyle")));
    assert.ok(problems.some((p) => p.startsWith("approvedAt")));
  });

  it("refuses fields the contract does not define, at every level", () => {
    const doc = example();
    (doc as Record<string, unknown>).extra = "x";
    doc.blocks[0].script = "x";
    (doc.look as Record<string, unknown>).css = "x";
    const r = parseTemplateDocument(doc);
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.ok(r.problems.some((p) => p.startsWith("The template has fields") && p.includes("extra")));
    assert.ok(r.problems.some((p) => p.startsWith("blocks[0] has fields") && p.includes("script")));
    assert.ok(r.problems.some((p) => p.startsWith("look has fields") && p.includes("css")));
  });

  it("refuses markup in placeholders and list items", () => {
    const doc = example();
    doc.blocks[0].placeholder = "[Add <b>summary</b>]";
    doc.blocks[1].items = ["[Add <script>]"];
    const r = parseTemplateDocument(doc);
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.ok(r.problems.some((p) => p.startsWith("blocks[0].placeholder")));
    assert.ok(r.problems.some((p) => p.startsWith("blocks[1].items[0]")));
  });

  it("keeps the research_ prefix for Research Studio papers", () => {
    const r = parseTemplateDocument({ ...example(), id: "research_imrad" });
    assert.equal(r.ok, false);
  });

  it("compares documents whatever their key order", () => {
    assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] }), canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 }));
    assert.notEqual(canonicalJson({ a: 1 }), canonicalJson({ a: 2 }));
  });
});

describe("placeholders left in an article", () => {
  it("lists each template placeholder once and ignores other brackets", () => {
    assert.deepEqual(leftoverPlaceholders("Intro [Add insight 1] then [Add insight 1] and [Your summary] [see note] [add lower]"), ["[Add insight 1]", "[Your summary]"]);
    assert.deepEqual(leftoverPlaceholders("All written."), []);
  });
});

describe("starting content from a template", () => {
  const all = (): TemplateDocument => {
    const r = parseTemplateDocument({
      ...example(),
      blocks: [
        { key: "cover", heading: null, kind: "image", placeholder: "[Add a cover image]", required: false, boxed: false },
        { key: "intro", heading: "Introduction", kind: "text", placeholder: "[Your opening]", required: true, boxed: true },
        { key: "points", heading: "Points", kind: "bullets", items: ["[Add point 1]"], required: false, boxed: false },
        { key: "steps", heading: "Steps", kind: "numbered", items: ["[Add step 1]", "[Add step 2]"], required: false, boxed: false },
        { key: "quote", heading: null, kind: "quote", placeholder: "[Add a quote]", required: false, boxed: false },
        { key: "table", heading: "Data", kind: "table", placeholder: "[Add the source of the table]", required: false, boxed: false },
        { key: "clip", heading: "Video", kind: "video", placeholder: "[Add a video]", required: false, boxed: false },
      ],
    });
    assert.ok(r.ok, r.ok ? "" : r.problems.join("\n"));
    return r.value;
  };

  it("builds every block kind as the editor's nodes", () => {
    const doc = JSON.parse(documentContent(all()));
    const types = doc.content.map((n: { type: string }) => n.type);
    assert.deepEqual(types, [
      "paragraph", // cover placeholder
      "heading",
      "paragraph",
      "heading",
      "bulletList",
      "heading",
      "orderedList",
      "blockquote",
      "heading",
      "table",
      "paragraph",
      "heading",
      "paragraph",
    ]);
    const table = doc.content[9];
    assert.equal(table.content.length, 3);
    assert.equal(table.content[0].content[0].type, "tableHeader");
    assert.equal(table.content[1].content.length, 3);
    assert.ok(blocksOf(documentContent(all())).length > 0);
  });

  it("leaves no placeholder the pre-submit check misses", () => {
    const text = articleJsonToText(documentContent(all()));
    const placeholders = text.match(/\[[^\]]*\]/g) ?? [];
    assert.equal(placeholders.length, 8);
    for (const p of placeholders) assert.ok(findPlaceholders(p).length > 0, p);
  });

  it("tells the picker and the reading page what they need", () => {
    const doc = all();
    assert.deepEqual(pickerTemplateOf(doc).chips, ["Cover", "Introduction", "Points", "Steps", "Quote", "Data", "Video"]);
    const view = templateViewOf(doc);
    assert.deepEqual(view.cover, { heading: null });
    assert.deepEqual(view.boxedHeadings, ["Introduction"]);
    assert.deepEqual(requiredHeadings(doc), ["Introduction"]);
  });

  it("finds required headings the writer removed", () => {
    const content = documentContent(all());
    assert.deepEqual(missingRequiredHeadings(["Introduction", "Data"], content), []);
    assert.deepEqual(missingRequiredHeadings(["introduction ", "Method"], content), ["Method"]);
    assert.deepEqual(missingRequiredHeadings(["Introduction"], "not json"), ["Introduction"]);
  });
});

describe("the reading page's look", async () => {
  const { splitForLook, lookStyle } = await import("./templateLook");
  const view = (over: Partial<ReturnType<typeof templateViewOf>["look"]> = {}, boxedHeadings: string[] = [], cover = true) => ({
    id: "t",
    version: 1,
    name: "T",
    look: { ...(example().look as unknown as ReturnType<typeof templateViewOf>["look"]), ...over },
    cover: cover ? { heading: null } : null,
    boxedHeadings,
  });
  const img = { type: "image", attrs: { src: "https://example.com/a.jpg" } };
  const h2 = (t: string) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: t }] });
  const p = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const body = JSON.stringify({ type: "doc", content: [img, h2("Intro"), p("a"), h2("Key points"), p("b"), h2("End"), p("c")] });

  it("leaves the body whole for the house look", () => {
    const parts = splitForLook(body, view());
    assert.equal(parts.cover, null);
    assert.deepEqual(parts.segments, [{ content: body, boxed: false }]);
    assert.deepEqual(splitForLook(body, null).segments, [{ content: body, boxed: false }]);
  });

  it("takes the cover out for full width and beside the headline, only when it is an image", () => {
    const parts = splitForLook(body, view({ coverLayout: "full_width" }));
    assert.ok(parts.cover?.includes("a.jpg"));
    assert.equal(JSON.parse(parts.segments[0].content).content.length, 6);
    const noImage = JSON.stringify({ type: "doc", content: [p("[Add a cover image]"), h2("Intro")] });
    assert.equal(splitForLook(noImage, view({ coverLayout: "beside_headline" })).cover, null);
    assert.equal(splitForLook(body, view({ coverLayout: "full_width" }, [], false)).cover, null);
  });

  it("puts boxed blocks on their own segments", () => {
    const parts = splitForLook(body, view({}, ["key points"]));
    assert.deepEqual(
      parts.segments.map((s) => [s.boxed, JSON.parse(s.content).content.length]),
      [
        [false, 3],
        [true, 2],
        [false, 2],
      ],
    );
  });

  it("only sets colours and fonts from the lists", () => {
    const style = lookStyle(view({ headingFont: "Playfair Display", accent: "#124D70" }));
    assert.equal(style["--tpl-accent"], "#124D70");
    assert.equal(style["--tpl-heading-font"], "var(--font-tpl-playfair-display), serif");
    assert.equal(style["--tpl-body-font"], "var(--font-inter), sans-serif");
  });
});
