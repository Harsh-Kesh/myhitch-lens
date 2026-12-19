import { test } from "node:test";
import assert from "node:assert/strict";

import { accountRow, activeTerms, adjustedCents, emailHash, feeAmount, LIST_FEE_BP, parseTerms, sameRequest, termsValues, unsupported, type BusinessIn, type TermsRow } from "./businessTermsRules";

// NexBoard plan 13zz66: business_accounts_v1 and account_terms_v1 (NEXBOARD_DATA_CONTRACT.md).

const now = new Date("2027-01-10T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const row = (o: Partial<TermsRow>): TermsRow => ({
  termsId: "t1", accountId: "u1", accountType: "organization", feeRateBp: null, feeAmountCents: null, subscriptionAdjustBp: null,
  effectiveFrom: day("2027-01-01"), effectiveUntil: null, status: "applied", appliedAt: null, noticeSentAt: null, syncedTo: null, endedAt: null, result: null, createdAt: day("2026-12-20"), ...o,
});

test("the fee on a sale is the business's own rate while its terms are in effect, else the catalogue's", () => {
  assert.equal(LIST_FEE_BP, 2000);
  assert.equal(feeAmount("sponsorship", 123.45), 24.69);
  assert.equal(feeAmount("sponsorship", 123.45, 500), 6.17);
  const rows = [row({ termsId: "a", feeRateBp: 500 }), row({ termsId: "b", feeRateBp: 1000, effectiveFrom: day("2027-02-01") }), row({ termsId: "x", feeRateBp: 1, status: "refused", effectiveFrom: day("2027-01-05") })];
  assert.equal(activeTerms(rows, now)?.termsId, "a"); // b has not started, x was refused
  assert.equal(activeTerms(rows, day("2027-02-02"))?.termsId, "b"); // a later termsId replaces the earlier one
  assert.equal(activeTerms([row({ feeRateBp: 500, effectiveUntil: day("2027-01-09") })], now), null); // ended: back to the catalogue
});

test("a terms request: 400 only without termsId; wrong values and per-unit fees are refused with the standard's codes", () => {
  assert.ok("error" in parseTerms(null, "u1", now));
  assert.ok("error" in parseTerms({ fee: { rateBp: 5 } }, "u1", now));
  const code = (b: Record<string, unknown>) => { const r = parseTerms({ termsId: "t", ...b }, "u1", now); return "error" in r ? "400" : (r.refusal ?? unsupported(r, "organization"))?.code ?? "ok"; };
  assert.equal(code({ fee: { rateBp: 500 }, subscriptionAdjustBp: -1500 }), "ok");
  assert.equal(code({ fee: { rateBp: 10_001 } }), "invalid_value");
  assert.equal(code({ subscriptionAdjustBp: 1.5 }), "invalid_value");
  assert.equal(code({}), "invalid_value");
  assert.equal(code({ fee: { amountCents: 150 } }), "not_supported");
  assert.equal(code({ subscriptionAdjustBp: 0, effectiveFrom: "2027-02-01T00:00:00Z", effectiveUntil: "2027-01-20T00:00:00Z" }), "invalid_value");
  const r = parseTerms({ termsId: "t", subscriptionAdjustBp: 1000 }, "u1", now);
  assert.ok(!("error" in r));
  if (!("error" in r)) {
    assert.deepEqual(termsValues(r, { feeRateBp: 500, subscriptionAdjustBp: -1500 }), { feeRateBp: 500, subscriptionAdjustBp: 1000 }); // the fee left out is kept
    assert.equal(unsupported({ ...r, fee: { rateBp: 1 } }, "institution")?.code, "not_supported");
    // the same termsId again is the same request whatever order the stored JSON comes back in; other details are not
    assert.ok(sameRequest(Object.fromEntries(Object.entries(r.body).reverse()), r.body));
    assert.ok(!sameRequest({ ...r.body, subscriptionAdjustBp: 900 }, r.body));
  }
});

test("a business_accounts_v1 row has the standard's shape and its price and fee after its terms", () => {
  const b: BusinessIn = {
    accountId: "u1", type: "organization", portalUserId: "auth0|abc", email: " Owner@Shop.com ", name: "Shop Pty Ltd", abn: "51824753556", country: "AU", status: "active", createdAt: day("2026-06-01"),
    subscriptions: [{ subscriptionId: "s1", itemId: "lens:business", status: "active", currency: "AUD", interval: "month", listAmountCents: 9900, renewsAt: "2027-01-15T00:00:00.000Z" }],
  };
  const out = accountRow(b, [row({ feeRateBp: 500, subscriptionAdjustBp: -1500 })], now);
  assert.deepEqual(Object.keys(out).sort(), ["abn", "accountId", "country", "createdAt", "emailHash", "fees", "legalName", "name", "portalUserId", "status", "subscriptions", "terms"]);
  assert.equal(out.emailHash, emailHash("owner@shop.com"));
  assert.match(out.emailHash!, /^[0-9a-f]{64}$/);
  assert.equal(out.subscriptions[0].amountCents, 8415);
  assert.deepEqual(Object.keys(out.subscriptions[0]).sort(), ["amountCents", "currency", "interval", "itemId", "listAmountCents", "renewsAt", "status", "subscriptionId"]);
  assert.deepEqual(out.fees, [{ itemId: "lens:sponsorship_commission", basis: "percent", rateBp: 500, amountCents: null, unit: "sponsorship", listRateBp: 2000, listAmountCents: null }]);
  assert.deepEqual(out.terms, { termsId: "t1", feeRateBp: 500, feeAmountCents: null, subscriptionAdjustBp: -1500, from: "2027-01-01T00:00:00.000Z", until: null });
  assert.equal(accountRow(b, [], now).fees[0].rateBp, 2000);
  assert.equal(adjustedCents(9900, 1000), 10890);
});
