import { test } from "node:test";
import assert from "node:assert/strict";

import { AD_CATALOG, bookableIssues, isAdFormat, issueLabel, spaceLeft, takesSpace } from "./adCatalog";

test("ad prices match the specification (AUD cents)", () => {
  const cents = Object.fromEntries(Object.values(AD_CATALOG).map((p) => [p.format, p.cents]));
  assert.deepEqual(cents, {
    quarter_page: 1499,
    half_page: 2499,
    full_page: 3999,
    double_page: 6999,
    inside_front_cover: 9999,
    inside_back_cover: 7999,
    back_cover: 14999,
    front_cover_feature: 19999,
    sponsored_2: 4999,
    sponsored_3: 6999,
    sponsored_4: 8999,
    homepage_7d: 2999,
  });
  assert.equal(AD_CATALOG.sponsored_4.businessOnly, true);
  assert.equal(isAdFormat("full_page"), true);
  assert.equal(isAdFormat("billboard"), false);
});

test("the next three issues are open for booking", () => {
  const issues = bookableIssues(new Date(Date.UTC(2026, 11, 26)));
  assert.deepEqual(issues.map((i) => i.id), ["2027-01", "2027-02", "2027-03"]);
  assert.equal(issueLabel("2027-01"), issues[0].label);
});

test("a held space counts until its hold runs out; a booked one always", () => {
  const now = new Date("2027-01-10T00:00:00Z");
  const later = new Date("2027-01-11T00:00:00Z");
  const earlier = new Date("2027-01-09T00:00:00Z");
  assert.equal(takesSpace("booked", null, now), true);
  assert.equal(takesSpace("approved", later, now), true);
  assert.equal(takesSpace("approved", earlier, now), false);
  assert.equal(takesSpace("submitted", null, now), false);
  assert.equal(spaceLeft("double_page", [{ status: "approved", holdUntil: later }], now), 0);
  assert.equal(spaceLeft("double_page", [{ status: "approved", holdUntil: earlier }], now), 1);
  assert.equal(spaceLeft("full_page", [{ status: "booked", holdUntil: null }, { status: "booked", holdUntil: null }, { status: "booked", holdUntil: null }], now), 0);
});
