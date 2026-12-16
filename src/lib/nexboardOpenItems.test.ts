import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { renderNoticeEmail } from "./email/templates";
import { changedPlanKey, lensPriceUpdate, newStripePrice, portalSteps, priceKey, pricesFrom, type PriceRow, type StripePrices } from "./lensPriceRules";
import { academicChangeEmail, addMonths, firstRenewalAfter, legalAudience, legalNoticeDue, legalNoticeEmail, legalNoticeLate, lensPriceEmail, type LegalVersion } from "./nexboardNoticeRules";
import { paymentRows, invoiceRows, planCents, refundRows, subscriptionRows } from "./nexboardRevenueRules";
import { parsePortalPlanKey } from "./portalBilling";

// NexBoard plan 13zz40, the open items: legal and plan-change notices, Lens prices from the database, refunds and fees.

const day = 86_400_000;
const now = new Date("2026-12-16T00:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * day);

// ---- 1. legal notices: who, when, once -----------------------------------------------------------------------------

const doc = (over: Partial<LegalVersion> = {}): LegalVersion => ({
  documentId: "d1", version: 2, platform: "lens", type: "terms_of_use", title: "Terms of Service", country: "AU", language: "en",
  effectiveFrom: at(30), noticeDays: 30, summaryOfChanges: "Clause 4 now covers AI tools.", ...over,
});

test("a legal version is noticed from when Lens holds it until it applies, only with noticeDays and only if shown here", () => {
  assert.equal(legalNoticeDue(doc(), now), true);
  assert.equal(legalNoticeDue(doc({ noticeDays: 0 }), now), false, "0 means no notice");
  assert.equal(legalNoticeDue(doc({ effectiveFrom: at(-1) }), now), false, "already in effect");
  assert.equal(legalNoticeDue(doc({ platform: "pass" }), now), false, "another platform's document");
  assert.equal(legalNoticeDue(doc({ platform: "group" }), now), true, "group documents are shown on Lens too");
  assert.equal(legalNoticeLate(doc({ effectiveFrom: at(31) }), now), false);
  assert.equal(legalNoticeLate(doc({ effectiveFrom: at(10) }), now), true, "sent with less than noticeDays left");
});

test("everyone is told, except about the creator agreement, which goes to authors", () => {
  assert.equal(legalAudience("terms_of_use"), "everyone");
  assert.equal(legalAudience("privacy_policy"), "everyone");
  assert.equal(legalAudience("creator_agreement"), "authors");
});

test("each account is told once per version: the claim is keyed by document, version and account", () => {
  const sql = readFileSync("prisma/migrations/20261227000000_nexboard_open_items/migration.sql", "utf8");
  assert.ok(/CONSTRAINT "LegalNotice_pkey" PRIMARY KEY \("documentId","version","userId"\)/.test(sql));
  assert.ok(/CONSTRAINT "PlanChangeNotice_pkey" PRIMARY KEY \("changeId","customerId"\)/.test(sql));
  assert.ok(!/DROP |ALTER COLUMN|DELETE |UPDATE "/.test(sql), "additive only");
  for (const stmt of sql.split(";").map((s) => s.replace(/--.*$/gm, "").trim()).filter(Boolean))
    assert.ok(/IF NOT EXISTS/.test(stmt), `not safe to run twice: ${stmt.slice(0, 60)}`);
  const code = readFileSync("src/lib/nexboardNotices.ts", "utf8");
  // the notice row and its email are written in one transaction; a row another run claimed first is skipped
  assert.ok(/INSERT INTO "LegalNotice"[\s\S]*NOT EXISTS[\s\S]*ON CONFLICT DO NOTHING\s+RETURNING "userId"/.test(code));
  assert.ok(/\$transaction[\s\S]*planChangeNotice\.create[\s\S]*emailOutbox\.createMany/.test(code));
});

test("the legal notice carries summaryOfChanges and links to the new version", () => {
  const e = renderNoticeEmail({ origin: "https://lens.example", ...legalNoticeEmail(doc({ summaryOfChanges: "Clause 4 <now> covers AI." })) });
  assert.match(e.subject, /Terms of Service/);
  assert.match(e.text, /Clause 4 <now> covers AI\./);
  assert.match(e.html, /Clause 4 &lt;now&gt; covers AI\./, "escaped in HTML");
  assert.match(e.text, /https:\/\/lens\.example\/terms\?version=2/);
  assert.match(e.text, /applies from/);
});

// ---- 2. plan change notices: when customers move --------------------------------------------------------------------

test("a customer moves at their first renewal at least 30 days after the notice", () => {
  assert.deepEqual(firstRenewalAfter(at(10), 1, now), addMonths(at(10), 1), "renews in 10 days: the renewal after");
  assert.deepEqual(firstRenewalAfter(at(40), 1, now), at(40), "renews in 40 days: that renewal");
  assert.deepEqual(firstRenewalAfter(at(30), 1, now), at(30), "exactly 30 days is enough");
  assert.deepEqual(firstRenewalAfter(at(5), 12, now), addMonths(at(5), 12), "yearly");
  assert.deepEqual(firstRenewalAfter(null, 1, now), at(30), "no renewal date: 30 days");
  assert.deepEqual(firstRenewalAfter(at(-3), 1, now), addMonths(at(-3), 2), "a period end already past steps on whole periods");
  assert.equal(addMonths(new Date("2027-01-31T05:00:00Z"), 1).toISOString(), "2027-02-28T05:00:00.000Z");
});

test("the plan notices say the old and new price and the date the customer moves", () => {
  const lens = renderNoticeEmail({ origin: "https://lens.example", ...lensPriceEmail({ planName: "Lens Creator", interval: "month", fromCents: 999, toCents: 1299, moveAt: new Date("2027-02-01T00:00:00Z") }) });
  assert.match(lens.text, /from A\$9\.99 to A\$12\.99 a month/);
  assert.match(lens.text, /1 February 2027/);
  const academic = academicChangeEmail({ institution: "Uni", planLabel: "Department", changes: { amountCents: 500000, "limits.members": 400 }, fromCents: 450000, toCents: 500000, perMonths: 12, moveAt: new Date("2027-03-01T00:00:00Z") });
  assert.deepEqual(academic.lines, [
    "The price of the Department plan on Lens Academic is changing from A$4500.00 to A$5000.00 a year.",
    "The Department plan is also changing its limits.",
    "Uni moves to the new plan at its renewal on 1 March 2027. Until then, nothing changes.",
  ]);
});

// ---- 3. Lens prices from the database ------------------------------------------------------------------------------

const row = (over: Partial<PriceRow>): PriceRow => ({ changeId: "c1", itemId: "lens:creator", amountCents: 1299, portalPlanKey: null, stripePriceId: null, appliedAt: at(-1), ...over });

test("the newest applied price is offered; a customer billed under an older one keeps it", () => {
  const none = pricesFrom([]);
  assert.deepEqual(none.offer("creator", "month"), { amountCents: 999, portalPlanKey: "creator_month", stripePriceId: null }, "no row: plans.ts");
  const key = changedPlanKey("creator", "month", "c1");
  const p = pricesFrom([row({ portalPlanKey: key }), row({ changeId: "c2", amountCents: 1499, portalPlanKey: changedPlanKey("creator", "month", "c2"), appliedAt: null })]);
  assert.deepEqual(p.offer("creator", "month"), { amountCents: 1299, portalPlanKey: key, stripePriceId: null }, "a scheduled row is not offered yet");
  assert.equal(p.offer("creator", "year").amountCents, 9900, "other items unchanged");
  assert.equal(p.amountFor("creator", "month", { portalPlanKey: "creator_month" }), 999, "kept the original price");
  assert.equal(p.amountFor("creator", "month", { portalPlanKey: key }), 1299);
  assert.equal(p.amountFor("creator", "month", null), 1299, "no subscription: the price offered");
  assert.equal(p.amountFor("professional", "month", { portalPlanKey: key }), 1999, "a key of another plan is not this plan's price");
  assert.ok(p.planKeys.includes(key) && p.planKeys.includes("business_year"));
  const s = pricesFrom([row({ stripePriceId: "price_new" })]);
  assert.equal(s.offer("creator", "month").stripePriceId, "price_new");
  assert.equal(s.amountFor("creator", "month", { stripePriceId: "price_old" }), 999);
  assert.equal(planCents("business", "month", 2, s, null), 4999 + 2 * 500);
});

test("only the price of a Lens plan changes by itself; anything else is refused with the standard's code", () => {
  assert.deepEqual(lensPriceUpdate({ action: "update", changes: { amountCents: 1299 } }), { ok: true, amountCents: 1299 });
  const code = (changes: Record<string, unknown>, action: "update" | "add" | "retire" = "update") => {
    const r = lensPriceUpdate({ action, changes });
    return r.ok ? "ok" : r.refusal.code;
  };
  assert.equal(code({ amountCents: 50 }), "invalid_value");
  assert.equal(code({ amountCents: 12.5 }), "invalid_value");
  assert.equal(code({ amountCents: 1299, name: "Writer" }), "not_switchable");
  assert.equal(code({ colour: "red" }), "unknown_field");
  assert.equal(code({}, "retire"), "needs_development");
  assert.equal(code({}, "add"), "needs_development");
});

test("through the Portal a new price is a new plan_key, which Lens's callback accepts, and the steps say where to add it", () => {
  const key = changedPlanKey("business", "year", "chg_42");
  assert.match(key, /^business_year_[0-9a-f]{8}$/);
  assert.deepEqual(parsePortalPlanKey(key), { plan: "business", interval: "year" });
  assert.equal(parsePortalPlanKey("business_year_xyz"), null);
  const steps = portalSteps("business", "year", 59900, "business_year", key).join("\n");
  assert.match(steps, /A\$599\.00 AUD per year/);
  assert.match(steps, new RegExp(`plan_key = 'business_year'`));
  assert.match(steps, new RegExp(`'${key}'`));
  assert.match(steps, /app_id = 'lens'/);
});

test("on Lens's own Stripe a new price is a new Stripe Price on the same product, once per change (fake Stripe)", async () => {
  const calls: { params: Record<string, unknown>; key: string }[] = [];
  const fake = (prices: Record<string, { id: string; product: string; currency: string; tax_behavior: string | null }>): StripePrices => ({
    prices: {
      retrieve: async (id) => prices[id],
      list: async ({ lookup_keys }) => ({ data: lookup_keys.flatMap((k) => (prices[k] ? [prices[k]] : [])) }),
      create: async (params, { idempotencyKey }) => {
        calls.push({ params, key: idempotencyKey });
        return { id: "price_created" };
      },
    },
  });
  const stripe = fake({ lens_creator_month: { id: "price_orig", product: "prod_creator", currency: "aud", tax_behavior: "inclusive" }, price_prev: { id: "price_prev", product: "prod_creator", currency: "aud", tax_behavior: null } });
  assert.equal(await newStripePrice(stripe, "creator", "month", 1299, "chg_1", null), "price_created");
  assert.deepEqual(calls[0].params.product, "prod_creator");
  assert.deepEqual([calls[0].params.unit_amount, calls[0].params.currency, calls[0].params.recurring, calls[0].params.tax_behavior], [1299, "aud", { interval: "month" }, "inclusive"]);
  assert.deepEqual(calls[0].params.metadata, { lens_plan: "creator", lens_interval: "month", nexboard_change: "chg_1" });
  assert.equal(calls[0].key, "lens-price-chg_1", "a retry gets the same price");
  await newStripePrice(stripe, "creator", "month", 1499, "chg_2", "price_prev");
  assert.equal(calls[1].params.product, "prod_creator", "copies the price offered now");
  await assert.rejects(newStripePrice(fake({}), "creator", "month", 1299, "chg_3", null));
  // a subscription on the new price is still known as a Lens plan
  assert.equal(priceKey({ lookup_key: null, metadata: { lens_plan: "creator", lens_interval: "month" } }), "lens_creator_month");
  assert.equal(priceKey({ lookup_key: "lens_business_year" }), "lens_business_year");
  assert.equal(priceKey({ lookup_key: null, metadata: {} }), null);
});

test("subscriptions are priced at what each customer is billed", () => {
  const p = pricesFrom([row({ portalPlanKey: "creator_month_aaaaaaaa" })]);
  const sub = { id: "s1", userId: "u1", plan: "creator" as const, interval: "month" as const, status: "active", currentPeriodEnd: null, cancelAtPeriodEnd: false, extraSeats: 0, updatedAt: now, stripeSubscriptionId: "sub_1" };
  const [kept, moved] = subscriptionRows([sub, { ...sub, id: "s2", portalPlanKey: "creator_month_aaaaaaaa" }], [], p);
  assert.deepEqual([kept.amountCents, moved.amountCents], [999, 1299]);
});

// ---- 4. refunds and Stripe's fees -------------------------------------------------------------------------------

test("a refund is its own row on the sale it refunds, in proportion; Stripe's fee is on the sale", () => {
  const sales = [
    ...paymentRows([{ id: "p1", subscriptionId: "s1", plan: "creator", interval: "year", grossCents: 9900, taxCents: 900, currency: "AUD", paidAt: at(-10), recordedAt: at(-10), processingCents: 207 }]),
    ...invoiceRows([{ id: "i1", amountCents: 450000, currency: "aud", paidAt: at(-5), updatedAt: at(-5), institutionId: "inst1", plan: "department", processingCents: null }]),
  ];
  assert.deepEqual([sales[0].processingCents, sales[1].processingCents], [207, null], "null: Stripe's fee could not be read");
  const refunds = refundRows(
    [
      { id: "r1", originalId: "subscription-payment:p1", amountCents: 4950, currency: "aud", refundedAt: at(-1), recordedAt: at(-1) },
      { id: "r2", originalId: "invoice:i1", amountCents: 999999, currency: "aud", refundedAt: at(-1), recordedAt: at(-1) },
      { id: "r3", originalId: "subscription-payment:gone", amountCents: 100, currency: "aud", refundedAt: at(-1), recordedAt: at(-1) },
    ],
    sales,
  );
  assert.equal(refunds.length, 2, "a refund of a sale Lens does not report is left out");
  const [half, whole] = refunds;
  assert.deepEqual(
    [half.id, half.kind, half.originalId, half.grossCents, half.taxCents, half.feeCents, half.thirdPartyCents, half.processingCents, half.itemId, half.subscriptionId],
    ["refund:r1", "refund", "subscription-payment:p1", 4950, 450, 4500, 0, 0, "lens:creator_year", "s1"],
  );
  assert.equal(whole.grossCents, 450000, "never more than the sale");
  for (const r of [...sales, ...refunds]) assert.equal(r.grossCents, r.feeCents + r.taxCents + r.thirdPartyCents, r.id);
});
