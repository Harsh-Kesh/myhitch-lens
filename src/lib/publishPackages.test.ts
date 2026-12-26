import { test } from "node:test";
import assert from "node:assert/strict";

import { choosePackage, countByTier, feeLabel, packageOptions, smallestTierFor, soldPerArticle, tierEntitlements } from "./publishPackages";

test("a free author sees Free, Creator AU$9.99 and Professional AU$19.99", () => {
  const o = packageOptions("free", {});
  assert.deepEqual(o.map((x) => [x.tier, x.feeCents, x.included]), [["free", 0, false], ["creator", 999, false], ["professional", 1999, false]]);
  assert.equal(feeLabel(o[1]), "AU$9.99 once approved");
  assert.equal(feeLabel(o[0]), "Free");
});

test("legacy subscribers keep their plan's package (and lower) at no charge", () => {
  const creator = packageOptions("creator", {});
  assert.equal(creator[1].feeCents, 0);
  assert.equal(creator[1].included, true);
  assert.equal(creator[2].feeCents, 1999);
  const pro = packageOptions("professional", {});
  assert.ok(pro.slice(1).every((o) => o.included && o.feeCents === 0));
  assert.equal(feeLabel(pro[2]), "Included in your plan");
});

test("Business members publish in the Business package only, free of charge", () => {
  const o = packageOptions("business", {});
  assert.deepEqual(o.map((x) => [x.tier, x.feeCents]), [["business", 0]]);
});

test("monthly caps: Free 2, Creator 10, Professional unlimited", () => {
  const o = packageOptions("free", { free: 2, creator: 10, professional: 99 });
  assert.ok(o[0].unavailable);
  assert.ok(o[1].unavailable);
  assert.equal(o[2].unavailable, null);
  const c = choosePackage(o, "free");
  assert.equal(c.ok, false);
  assert.equal(choosePackage(o, "professional").ok, true);
  assert.equal(choosePackage(o, "business").ok, false);
  assert.equal(choosePackage(o, undefined).ok, false);
});

test("package limits follow the specification", () => {
  assert.deepEqual(tierEntitlements("free").magazineRange, { from: 121, to: 124 });
  assert.equal(tierEntitlements("free").maxPagesPerArticle, 2);
  assert.deepEqual(tierEntitlements("creator").magazineRange, { from: 57, to: 120 });
  assert.equal(tierEntitlements("creator").maxPagesPerArticle, 2);
  assert.deepEqual(tierEntitlements("professional").magazineRange, { from: 9, to: 120 });
  assert.equal(tierEntitlements("professional").maxPagesPerArticle, 3);
  assert.equal(tierEntitlements("business").maxPagesPerArticle, 4);
});

test("the smallest package that fits is suggested", () => {
  const o = packageOptions("free", {});
  assert.equal(smallestTierFor(o, 1, false), "free");
  assert.equal(smallestTierFor(o, 2, true), "creator");
  assert.equal(smallestTierFor(o, 3, false), "professional");
  assert.equal(smallestTierFor(o, 5, false), null);
  assert.equal(smallestTierFor(packageOptions("free", { free: 2 }), 1, false), "creator");
});

test("older articles without a package count against the author's plan", () => {
  assert.deepEqual(countByTier([{ publishTier: null }, { publishTier: "creator" }, { publishTier: null }], "free"), { free: 2, creator: 1 });
});

test("Creator and Professional can't be started as recurring plans while pay per article is on", () => {
  const before = process.env.LENS_PAY_PER_ARTICLE;
  try {
    delete process.env.LENS_PAY_PER_ARTICLE;
    assert.equal(soldPerArticle("creator"), true);
    assert.equal(soldPerArticle("professional"), true);
    assert.equal(soldPerArticle("business"), false);
    process.env.LENS_PAY_PER_ARTICLE = "false";
    assert.equal(soldPerArticle("creator"), false);
  } finally {
    if (before === undefined) delete process.env.LENS_PAY_PER_ARTICLE;
    else process.env.LENS_PAY_PER_ARTICLE = before;
  }
});
