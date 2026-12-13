import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { blocksOf } from "./articleBlocks";
import {
  ARTICLE_TEMPLATES,
  BUILTIN_TEMPLATES,
  isLanguageCode,
  isTemplateId,
  readingMinutes,
  templateContent,
  templateOf,
} from "./articleTemplates";
import { findPlaceholders } from "./preSubmitCheck";
import { canonicalJson, parseTemplateDocument } from "./templateDocument";
import { articleJsonToText } from "./writingCheck";

describe("article templates", () => {
  it("offers the three MVP templates from the spec", () => {
    assert.deepEqual(
      ARTICLE_TEMPLATES.map((t) => t.label),
      ["Standard Editorial", "Academic & Research", "Business & Professional"],
    );
  });

  it("recognises only real template ids", () => {
    assert.equal(isTemplateId("academic_research"), true);
    assert.equal(isTemplateId("visual_storytelling"), false); // a later release
    assert.equal(isTemplateId(undefined), false);
    assert.equal(templateOf("nope"), null);
  });

  for (const template of ARTICLE_TEMPLATES) {
    it(`${template.label}: produces a valid editor document`, () => {
      const doc = JSON.parse(templateContent(template.id));
      assert.equal(doc.type, "doc");
      assert.ok(Array.isArray(doc.content) && doc.content.length > 0);
      // the app's reader can show it
      assert.ok(blocksOf(templateContent(template.id)).length > 0);
    });

    it(`${template.label}: every placeholder is caught by the pre-submit check, so none can be submitted as is`, () => {
      const text = articleJsonToText(templateContent(template.id));
      const placeholders = text.match(/\[[^\]]*\]/g) ?? [];
      assert.ok(placeholders.length > 0);
      for (const p of placeholders) assert.ok(findPlaceholders(p).length > 0, `not caught: ${p}`);
    });
  }

  for (const template of ARTICLE_TEMPLATES) {
    it(`${template.label}: version 1 passes every rule NexBoard's templates must pass`, () => {
      const parsed = parseTemplateDocument(JSON.parse(JSON.stringify(BUILTIN_TEMPLATES[template.id])));
      assert.deepEqual(parsed.ok ? [] : parsed.problems, []);
      assert.equal(BUILTIN_TEMPLATES[template.id].name, template.label);
      assert.equal(BUILTIN_TEMPLATES[template.id].contentType, template.contentType);
    });

    it(`${template.label}: version 1 starts the editor exactly as the hand-written template did`, () => {
      assert.equal(canonicalJson(JSON.parse(templateContent(template.id))), canonicalJson(LEGACY[template.id]));
    });
  }

  it("academic template carries its spec blocks", () => {
    const headings = blocksOf(templateContent("academic_research"))
      .filter((b) => b.type === "heading")
      .map((b) => ("text" in b ? b.text : ""));
    for (const h of ["Abstract", "Methodology", "Findings", "References"]) assert.ok(headings.includes(h), h);
  });

  it("business template carries its spec blocks", () => {
    const headings = blocksOf(templateContent("business_professional"))
      .filter((b) => b.type === "heading")
      .map((b) => ("text" in b ? b.text : ""));
    for (const h of ["Executive summary", "Key insights", "Data and charts", "Recommendations"]) assert.ok(headings.includes(h), h);
  });
});

describe("language and reading time", () => {
  it("accepts listed languages only", () => {
    assert.equal(isLanguageCode("en"), true);
    assert.equal(isLanguageCode("xx"), false);
    assert.equal(isLanguageCode(42), false);
  });

  it("reads at about 200 words a minute, never under a minute", () => {
    assert.equal(readingMinutes(0), 1);
    assert.equal(readingMinutes(150), 1);
    assert.equal(readingMinutes(1000), 5);
  });
});

// The editor content the templates produced before they became documents (articleTemplates.ts at b0f1693).
type N = { type: string; attrs?: Record<string, unknown>; content?: N[]; text?: string };
const h = (text: string): N => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
const p = (text: string): N => ({ type: "paragraph", content: [{ type: "text", text }] });
const ul = (items: string[]): N => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [p(t)] })) });
const ol = (items: string[]): N => ({ type: "orderedList", attrs: { start: 1 }, content: items.map((t) => ({ type: "listItem", content: [p(t)] })) });
const LEGACY: Record<string, N> = {
  standard_editorial: {
    type: "doc",
    content: [
      p("[Add a cover image with the image button]"),
      h("Introduction"),
      p("[Your opening: what happened and why]"),
      h("The story"),
      p("[Add the body of your article]"),
      h("Conclusion"),
      p("[Your conclusion and key takeaway]"),
    ],
  },
  academic_research: {
    type: "doc",
    content: [
      h("Abstract"),
      p("[Your abstract, about 150-250 words]"),
      h("Methodology"),
      p("[Add your data, sample and methods]"),
      h("Findings"),
      p("[Add your findings, citing (Author, 2026)]"),
      h("Discussion"),
      p("[Add what the findings mean]"),
      h("References"),
      ol(["[Add reference: Author (Year). Title. Link]"]),
    ],
  },
  business_professional: {
    type: "doc",
    content: [
      h("Executive summary"),
      p("[Your summary: situation, insight, advice]"),
      h("Key insights"),
      ul(["[Add insight 1]", "[Add insight 2]", "[Add insight 3]"]),
      h("Data and charts"),
      p("[Add a chart or table, with its source]"),
      h("Recommendations"),
      ol(["[Add recommendation 1]", "[Add recommendation 2]"]),
    ],
  },
};
