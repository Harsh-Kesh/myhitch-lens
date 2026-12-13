import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { blocksOf } from "./articleBlocks";
import {
  ARTICLE_TEMPLATES,
  isLanguageCode,
  isTemplateId,
  readingMinutes,
  templateContent,
  templateOf,
} from "./articleTemplates";
import { findPlaceholders } from "./preSubmitCheck";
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
