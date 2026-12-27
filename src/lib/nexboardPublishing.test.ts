import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { AD_CATALOG } from "./adCatalog";
import { adItem, articleItem, isOneTimeItem, lensPriceUpdate, MAX_ONE_TIME_CENTS, ONE_TIME_DEFAULTS, pricesFrom } from "./lensPriceRules";
import { previewAllowed } from "./nexboardBusiness";
import { parsePublishingDecision } from "./nexboardPublishing";
import { orderRows } from "./nexboardRevenueRules";
import { lockedFee, packageOptions } from "./publishPackages";

// NexBoard plan 13zz74: articles and advertisements decided in NexBoard, one-time prices, paid orders as sales.

test("a decision body is read; a refusal needs a reason; publishAt only approves an article", () => {
  assert.deepEqual(parsePublishingDecision({ decision: "approve" }, true), { ok: true, value: { decision: "approve", reasons: [] } });
  assert.deepEqual(parsePublishingDecision({ decision: "reject", reasons: [" Copied. ", ""] }, false), { ok: true, value: { decision: "reject", reasons: ["Copied."] } });
  const dated = parsePublishingDecision({ decision: "approve", publishAt: "2027-01-05T00:00:00Z" }, true);
  assert.ok(dated.ok && dated.value.publishAt?.toISOString() === "2027-01-05T00:00:00.000Z");
  for (const [body, article] of [
    [null, true],
    [{ decision: "publish" }, true],
    [{ decision: "reject" }, true],
    [{ decision: "request_changes", reasons: ["  "] }, true],
    [{ decision: "reject", reasons: "no" }, true],
    [{ decision: "reject", reasons: ["x".repeat(301)] }, true],
    [{ decision: "reject", reasons: Array(11).fill("x") }, true],
    [{ decision: "approve", publishAt: "soon" }, true],
    [{ decision: "reject", reasons: ["x"], publishAt: "2027-01-05T00:00:00Z" }, true],
    [{ decision: "approve", publishAt: "2027-01-05T00:00:00Z" }, false],
  ] as const) assert.equal(parsePublishingDecision(body, article).ok, false, JSON.stringify(body));
});

test("every article fee and advertisement has a price NexBoard can change, up to the business login's ceiling", () => {
  assert.equal(ONE_TIME_DEFAULTS.size, 2 + Object.keys(AD_CATALOG).length);
  const none = pricesFrom([]);
  assert.equal(none.oneTime(articleItem("creator")), 999);
  assert.equal(none.oneTime(adItem("full_page")), AD_CATALOG.full_page.cents);
  assert.equal(isOneTimeItem("article:free"), false);
  const row = { changeId: "c1", itemId: "article:creator", amountCents: 1299, portalPlanKey: null, stripePriceId: null, effectiveFrom: null, appliedAt: new Date("2026-12-01T00:00:00Z"), createdAt: new Date("2026-12-01T00:00:00Z") };
  assert.equal(pricesFrom([row]).oneTime("article:creator"), 1299);
  assert.equal(pricesFrom([{ ...row, appliedAt: null }]).oneTime("article:creator"), 999); // approved for later: not offered yet
  const change = (itemId: string, amountCents: number) => lensPriceUpdate({ itemId, action: "update", changes: { amountCents } }).ok;
  assert.equal(change("article:creator", 1299), true);
  assert.equal(change("ad:full_page", MAX_ONE_TIME_CENTS), true);
  assert.equal(change("ad:full_page", MAX_ONE_TIME_CENTS + 1), false);
  assert.equal(change("lens:business", MAX_ONE_TIME_CENTS + 1), true); // plans have no such ceiling
});

test("a new fee is for new submissions; one sent in again in the same package keeps its fee", () => {
  const [, creator] = packageOptions("free", {}, { creator: 1299, professional: 1999 });
  assert.equal(creator.feeCents, 1299);
  assert.equal(lockedFee(creator, { publishTier: null, publishFeeCents: null }), 1299);
  assert.equal(lockedFee(creator, { publishTier: "creator", publishFeeCents: 999 }), 999);
  assert.equal(lockedFee(creator, { publishTier: "professional", publishFeeCents: 1999 }), 1299);
  assert.equal(lockedFee({ tier: "creator", feeCents: 0 }, { publishTier: "creator", publishFeeCents: 999 }), 0); // now included in their plan
});

test("a paid order is one sale under its SKU; unpaid, free and test-button orders are not money", () => {
  const paidAt = new Date("2026-12-20T00:00:00Z");
  const o = { id: "o1", sku: "article:creator", amountCents: 999, currency: "aud", provider: "portal", articleId: "a1", adBookingId: null, paidAt };
  const rows = orderRows([
    o,
    { ...o, id: "o2", sku: "ad:full_page", amountCents: 20000, articleId: null, adBookingId: "b1" },
    { ...o, id: "o3", paidAt: null },
    { ...o, id: "o4", amountCents: 0 },
    { ...o, id: "o5", provider: "test" },
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.kind, r.itemId, r.objectType, r.objectId, r.grossCents, r.currency]), [
    ["order:o1", "sale", "article:creator", "article", "a1", 999, "AUD"],
    ["order:o2", "sale", "ad:full_page", "ad_booking", "b1", 20000, "AUD"],
  ]);
  for (const r of rows) assert.equal(r.grossCents, r.feeCents + r.taxCents + r.thirdPartyCents);
});

test("an article's preview link does not open a business page", () => {
  const saved = process.env.NEXBOARD_API_KEY;
  process.env.NEXBOARD_API_KEY = "k";
  try {
    const now = 1_800_000_000_000;
    const exp = now / 1000 + 3600;
    const sig = createHmac("sha256", "k").update(`article:a1:${exp}`).digest("hex");
    assert.equal(previewAllowed("a1", String(exp), sig, now, "article"), true);
    assert.equal(previewAllowed("a1", String(exp), sig, now), false);
  } finally {
    if (saved === undefined) delete process.env.NEXBOARD_API_KEY;
    else process.env.NEXBOARD_API_KEY = saved;
  }
});
