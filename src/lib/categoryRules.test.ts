import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestCategory, parseNewCategory, TAG_CATEGORY_MAP } from "./categoryRules";

describe("bestCategory", () => {
  it("files by Lens's own keyword lists, as before the move", () => {
    assert.equal(bestCategory(["Machine Learning", "LLM"], TAG_CATEGORY_MAP), "AI");
    assert.equal(bestCategory(["Freight", "Shipping"], TAG_CATEGORY_MAP), "Supply Chain");
    assert.equal(bestCategory(["Gardening"], TAG_CATEGORY_MAP), "Research"); // no match: the old fallback
  });
  it("files under a category NexBoard added, by its keywords", () => {
    const map = { ...TAG_CATEGORY_MAP, Sport: ["sport", "football", "afl"] };
    assert.equal(bestCategory(["AFL", "Grand Final"], map), "Sport");
    assert.equal(bestCategory(["AFL", "Grand Final"], TAG_CATEGORY_MAP), "Research"); // without it, nowhere better
  });
});

describe("parseNewCategory", () => {
  it("takes a name and keywords, with the name always a keyword", () => {
    assert.deepEqual(parseNewCategory({ name: "  Arts & Culture ", keywords: ["Music", "music", "Film and TV", 3], source: "nexboard" }), {
      ok: true,
      value: { name: "Arts & Culture", slug: "arts-and-culture", keywords: ["arts & culture", "music", "film and tv"] },
    });
    assert.deepEqual(parseNewCategory({ name: "Sport" }), { ok: true, value: { name: "Sport", slug: "sport", keywords: ["sport"] } });
  });
  it("refuses bad names and keyword lists", () => {
    for (const body of [null, {}, { name: "x" }, { name: "a".repeat(41) }, { name: "<script>" }, { name: "Sport", keywords: "sport" }, { name: "Sport", keywords: Array(31).fill("k") }]) {
      assert.equal(parseNewCategory(body).ok, false, JSON.stringify(body));
    }
  });
});
