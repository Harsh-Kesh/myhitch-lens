import { test } from "node:test";
import assert from "node:assert/strict";

import { chargeText, defaultRow, featureLines, parseFeatureLines, parsePlanChange } from "./academicPlanRules";

test("feature lines round-trip a plan's limits", () => {
  const row = defaultRow("institution");
  const parsed = parseFeatureLines(featureLines(row));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, {
    members: 5000,
    departments: null,
    submissionsPerMonth: 500,
    scansPerMonth: 500,
    months: 12,
    analyticsExport: true,
    profilePage: true,
    support: "account_manager",
  });
});

test("feature lines refuse unknown labels and bad values, listing each", () => {
  const r = parseFeatureLines(["Members: lots", "Unicorns: 3", "Support: phone", "Months: 0"]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.problems.length, 4);
});

test("a price change sets the amount and period", () => {
  const r = parsePlanChange({ changeId: "chg_1", itemId: "academic:department", kind: "price", proposed: { basis: "period", amountCents: 450000, interval: "year" } });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value, { changeId: "chg_1", plan: "department", kind: "price", update: { basis: "period", amountCents: 450000, months: 12 } });
});

test("by quote and free clear the amount", () => {
  const r = parsePlanChange({ changeId: "chg_2", itemId: "academic:consortium", kind: "price", proposed: { basis: "quote" } });
  assert.ok(r.ok && r.value.update.amountCents === null && r.value.update.basis === "quote");
});

test("Lens's own plans, new plans and bad bodies are refused with reasons", () => {
  const lens = parsePlanChange({ changeId: "c3", itemId: "lens:creator", kind: "price", proposed: { basis: "period", amountCents: 1299, interval: "month" } });
  assert.ok(!lens.ok && lens.problems.some((p) => p.includes("Stripe")));
  const add = parsePlanChange({ changeId: "c4", itemId: null, kind: "add", proposed: { name: "Faculty" } });
  assert.ok(!add.ok && add.problems.some((p) => p.includes("code")));
  const bad = parsePlanChange({ changeId: "has space", itemId: "academic:nope", kind: "price", proposed: { basis: "percent" } });
  assert.ok(!bad.ok && bad.problems.length === 3);
});

test("retire, rename and describe", () => {
  const retire = parsePlanChange({ changeId: "c5", itemId: "academic:pilot", kind: "retire" });
  assert.ok(retire.ok && retire.value.update.retired === true);
  const rename = parsePlanChange({ changeId: "c6", itemId: "academic:pilot", kind: "rename", proposed: { name: "  Trial " } });
  assert.ok(rename.ok && rename.value.update.label === "Trial");
  const describe = parsePlanChange({ changeId: "c7", itemId: "academic:pilot", kind: "describe", proposed: { description: "" } });
  assert.ok(!describe.ok);
});

test("charge text", () => {
  assert.equal(chargeText(defaultRow("pilot")), "Free for 3 months");
  assert.equal(chargeText(defaultRow("department")), "By quote");
  assert.equal(chargeText({ basis: "period", amountCents: 450000, currency: "aud", months: 12 }), "$4,500.00 a year");
});
