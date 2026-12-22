import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { defaultRow, parseStandardChange, standardUpdate } from "./academicPlanRules";
import { documentsOf, handTyped, liveByType, liveFor, parseDocument, renderMarkdown, sha256, statusOf } from "./legalDocRules";
import { matterItem, parseDecision, parseMatterId, parseMattersQuery, selectMatters } from "./legalMatterRules";
import { eventRows, invoiceRows, ledgerRows, parsePaging, paymentRows, planCents, sinceSorted, subscriptionRows, type Tx } from "./nexboardRevenueRules";

// NexBoard plan 13zz40: the platform data standard's plans, legal and revenue contracts (NEXBOARD_DATA_CONTRACT.md).

const keys = (o: object) => Object.keys(o).sort();

// ---- plans -------------------------------------------------------------------------------------------------------

test("a standard change body is read; anything that isn't a change is a 400 sentence", () => {
  const ok = parseStandardChange({ changeId: "chg_1", itemId: "academic:department", changes: { amountCents: 450000, basis: "period", interval: "year" } });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.value, { changeId: "chg_1", itemId: "academic:department", action: "update", changes: { amountCents: 450000, basis: "period", interval: "year" }, effectiveFrom: null, existingCustomers: "keep" });
  for (const bad of [null, [], {}, { changeId: "x" }, { changeId: "x", itemId: "y" }, { changeId: "x", itemId: "y", action: "move" }, { changeId: "x", itemId: "y", changes: { a: 1 }, effectiveFrom: "soon" }])
    assert.equal(parseStandardChange(bad).ok, false);
});

test("an academic price change sets the columns; a bad value or a locked field is refused with the standard's code", () => {
  const row = defaultRow("department");
  assert.deepEqual(standardUpdate(row, { action: "update", changes: { basis: "period", amountCents: 450000, interval: "year" } }), { ok: true, update: { basis: "period", amountCents: 450000, months: 12 } });
  assert.deepEqual(standardUpdate(row, { action: "update", changes: { "limits.members": 400, name: "Faculty" } }), { ok: true, update: { members: 400, label: "Faculty" } });
  const code = (changes: Record<string, unknown>, action: "update" | "add" | "retire" = "update") => {
    const r = standardUpdate(row, { action, changes });
    return r.ok ? "ok" : r.refusal.code;
  };
  assert.equal(code({ basis: "period" }), "invalid_value"); // a quote plan moved to period needs a price
  assert.equal(code({ amountCents: 5 }), "invalid_value");
  assert.equal(code({ tax: "gst_added" }), "not_switchable");
  assert.equal(code({ colour: "red" }), "unknown_field");
  assert.equal(code({}, "add"), "needs_development");
  assert.deepEqual(standardUpdate(row, { action: "retire", changes: {} }), { ok: true, update: { retired: true } });
});

// ---- legal documents ---------------------------------------------------------------------------------------------

const body = "# Terms\n\n## 1. Use\n\nBe kind. <script>alert(1)</script> [x](javascript:alert(1)) [ok](https://myhitch.com.au)";
const doc = (over: Record<string, unknown> = {}) => ({
  sendId: "send-1", documentId: "8f8e9a3c-1d2b-4c5d-8e7f-0a1b2c3d4e5f", type: "terms_of_use", platform: "lens", version: 1, title: "Terms of Service",
  country: "AU", language: "en", effectiveFrom: "2026-12-01T00:00:00.000Z", body, sha256: sha256(body), summaryOfChanges: null, acceptance: "new_users", noticeDays: 0, approvedAt: "2026-11-30T00:00:00.000Z", ...over,
});

test("a document is checked: 400 for a body that isn't one, a refusal for a wrong hash, country or language", () => {
  const r = parseDocument(doc());
  assert.ok("row" in r);
  if ("row" in r) assert.deepEqual(keys(r.row), keys({ documentId: 1, version: 1, sendId: 1, platform: 1, type: 1, title: 1, country: 1, language: 1, effectiveFrom: 1, body: 1, sha256: 1, summaryOfChanges: 1, acceptance: 1, noticeDays: 1, approvedAt: 1 }));
  assert.ok("error" in parseDocument({ ...doc(), documentId: "nope" }));
  const refusal = (o: Record<string, unknown>) => { const x = parseDocument(doc(o)); return "refusal" in x ? x.refusal.code : null; };
  assert.equal(refusal({ sha256: "0".repeat(64) }), "hash_mismatch");
  assert.equal(refusal({ country: "XX" }), "unknown_country");
  assert.equal(refusal({ language: "qq" }), "unknown_language");
  assert.equal(refusal({ body: " " }), "invalid_body");
  const group = parseDocument(doc({ group: true, platform: undefined }));
  assert.ok("row" in group && group.row.platform === "group");
});

test("the live version is the highest that has started; a later one is scheduled; another platform's is only stored", () => {
  const at = (d: string) => new Date(d);
  const v = (version: number, effective: string, platform = "lens") => ({ documentId: "d1", version, platform, type: "terms_of_use", country: "AU", language: "en", effectiveFrom: at(effective), sha256: "x" });
  const rows = [v(1, "2026-01-01T00:00:00Z"), v(2, "2026-06-01T00:00:00Z"), v(3, "2027-06-01T00:00:00Z")];
  const now = Date.parse("2026-12-16T00:00:00Z");
  assert.equal(documentsOf(rows, now)[0].live?.version, 2);
  assert.deepEqual(rows.map((r) => statusOf(r, rows, now)), ["stored", "live", "scheduled"]);
  assert.equal(statusOf({ ...v(1, "2026-01-01T00:00:00Z", "pass"), documentId: "d2" }, [{ ...v(1, "2026-01-01T00:00:00Z", "pass"), documentId: "d2" }], now), "stored");
  const group = { ...v(1, "2026-01-01T00:00:00Z", "group"), documentId: "g" };
  assert.equal(liveFor([group, ...rows], "terms_of_use", now)?.documentId, "d1"); // Lens's own before the group's
  assert.deepEqual(handTyped(new Set(["terms_of_use"])).map((p) => p.path), ["/privacy", "/submit"]);
  const cookies = { ...v(1, "2026-01-01T00:00:00Z", "group"), documentId: "c", type: "cookie_policy" };
  const mart = { ...v(1, "2026-01-01T00:00:00Z", "mart"), documentId: "m", type: "refund_policy" };
  assert.deepEqual(liveByType([group, ...rows, cookies, mart], now).map((r) => r.documentId), ["d1", "c"]); // one per type, none from other platforms
});

test("Markdown is shown with raw HTML and script links switched off", () => {
  const html = renderMarkdown(body);
  assert.ok(html.includes("<h1>Terms</h1>"));
  assert.ok(!html.includes("<script>") && html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(html.includes('href="https://myhitch.com.au"'));
});

// ---- legal matters -----------------------------------------------------------------------------------------------

test("a matter list item has every legal_matters_v1 field and no personal detail", () => {
  const m = matterItem({ source: "copyright", id: "t1", open: true, openedAt: new Date("2026-12-01T00:00:00Z"), changedAt: [null, new Date("2026-12-02T00:00:00Z")], subjectId: "a1", decisionId: null });
  assert.deepEqual(keys(m), keys({ matterId: 1, kind: 1, status: 1, openedAt: 1, updatedAt: 1, dueAt: 1, dueReason: 1, risk: 1, summary: 1, subject: 1, actions: 1, decisionId: 1 }));
  assert.equal(m.matterId, "copyright:t1");
  assert.equal(m.kind, "copyright_claim");
  assert.equal(m.updatedAt, "2026-12-02T00:00:00.000Z");
  assert.deepEqual(m.actions, ["remove_content", "reject"]);
  const closed = matterItem({ source: "counter", id: "t1", open: false, openedAt: new Date("2026-01-01T00:00:00Z"), changedAt: [], subjectId: "a1", decisionId: "d1" });
  assert.deepEqual(closed.actions, []);
  const now = Date.parse("2026-12-16T00:00:00Z");
  assert.deepEqual(selectMatters([m, closed], { all: false, since: null }, now).map((x) => x.matterId), ["copyright:t1"]);
  assert.equal(selectMatters([m, closed], { all: true, since: null }, now).length, 1); // closed more than 90 days ago
  assert.deepEqual(parseMatterId("comment:c1"), { source: "comment", id: "c1" });
  assert.equal(parseMatterId("dispute:1"), null);
});

test("matter queries and decisions are checked", () => {
  assert.ok(parseMattersQuery(new URLSearchParams("status=all&limit=500")).ok);
  for (const q of ["status=closed", "limit=0", "limit=501", "offset=-1", "since=yesterday"]) assert.equal(parseMattersQuery(new URLSearchParams(q)).ok, false);
  assert.ok(parseDecision({ decisionId: "d1", action: "remove_content", reasons: "Clear copy." }).ok);
  assert.equal(parseDecision({ decisionId: "d1", action: "burn" }).ok, false);
  assert.equal(parseDecision({ action: "close" }).ok, false);
});

// ---- revenue -----------------------------------------------------------------------------------------------------

const TX_FIELDS = keys({ id: 1, kind: 1, originalId: 1, occurredAt: 1, recordedAt: 1, country: 1, currency: 1, soldVia: 1, grossCents: 1, feeCents: 1, taxCents: 1, thirdPartyCents: 1, processingCents: 1, processingPaidBy: 1, itemId: 1, amountCents: 1, rateBp: 1, subscriptionId: 1, objectType: 1, objectId: 1 });
const t0 = new Date("2026-12-01T00:00:00Z");

test("every transaction has every transactions_v1 field, and gross = fee + tax + third party", () => {
  const rows: Tx[] = [
    ...ledgerRows([{ id: "l1", type: "sponsorship", gross: "123.45", feeApplied: "24.69", currency: "AUD", articleId: "a1", createdAt: t0 }, { id: "l2", type: "report_sale", gross: 0, feeApplied: 0, currency: "AUD", articleId: null, createdAt: t0 }]),
    ...invoiceRows([{ id: "i1", amountCents: 450000, currency: "aud", paidAt: t0, updatedAt: t0, institutionId: "inst1", plan: "department" }, { id: "i2", amountCents: 100, currency: "aud", paidAt: null, updatedAt: t0, institutionId: "inst1", plan: "pilot" }]),
    ...paymentRows([{ id: "p1", subscriptionId: "s1", plan: "creator", interval: "year", grossCents: 9900, taxCents: 900, currency: "AUD", paidAt: t0, recordedAt: t0 }]),
  ];
  assert.equal(rows.length, 3); // a zero sale and an unpaid invoice are not money that moved
  for (const r of rows) {
    assert.deepEqual(keys(r), TX_FIELDS);
    assert.equal(r.grossCents, r.feeCents + r.taxCents + r.thirdPartyCents, r.id);
    assert.ok(r.grossCents > 0 && r.feeCents >= 0 && r.taxCents >= 0 && r.thirdPartyCents >= 0 && (r.processingCents ?? 0) >= 0);
  }
  assert.deepEqual([rows[0].grossCents, rows[0].feeCents, rows[0].thirdPartyCents, rows[0].rateBp, rows[0].itemId], [12345, 2469, 9876, 2000, "lens:sponsorship_commission"]);
  assert.deepEqual([rows[1].id, rows[1].feeCents, rows[1].itemId, rows[1].currency], ["invoice:i1", 450000, "academic:department", "AUD"]);
  assert.deepEqual([rows[2].feeCents, rows[2].taxCents, rows[2].itemId, rows[2].subscriptionId], [9000, 900, "lens:creator_year", "s1"]);
});

const ev = (id: string, event: string, plan: "free" | "creator" | "professional" | "business", at: string, extra: Partial<{ previousPlan: "creator" | null; interval: "month" | "year" }> = {}) => ({
  id, subscriptionId: "s1", event, plan, previousPlan: extra.previousPlan ?? null, interval: extra.interval ?? "month", extraSeats: 0, occurredAt: new Date(at), recordedAt: new Date(at),
});

test("subscriptions: current state from the row, an ended one's plan from its history", () => {
  const history = [ev("e1", "started", "creator", "2026-10-01T00:00:00Z"), ev("e2", "upgraded", "professional", "2026-11-01T00:00:00Z", { previousPlan: "creator" }), ev("e3", "ended", "professional", "2026-12-01T00:00:00Z")];
  const sub = { id: "s1", userId: "u1", plan: "free" as const, interval: null, status: "canceled", currentPeriodEnd: null, cancelAtPeriodEnd: false, extraSeats: 0, updatedAt: new Date("2026-12-01T00:00:00Z") };
  const [s] = subscriptionRows([sub, { ...sub, id: "never", userId: "u2", status: "incomplete" }], history);
  assert.deepEqual(keys(s), keys({ id: 1, accountId: 1, itemId: 1, status: 1, amountCents: 1, currency: 1, interval: 1, startedAt: 1, currentPeriodEnd: 1, endedAt: 1, country: 1, soldVia: 1 }));
  assert.deepEqual([s.status, s.itemId, s.amountCents, s.startedAt, s.endedAt], ["ended", "lens:professional", 1999, "2026-10-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
  const live = subscriptionRows([{ ...sub, plan: "business", interval: "month", status: "active", cancelAtPeriodEnd: true, extraSeats: 2 }], [])[0];
  assert.deepEqual([live.status, live.amountCents], ["cancelling", 4999 + 2 * 500]);
  assert.equal(planCents("creator", "year"), 9900);
});

test("subscription events have every subscription_events_v1 field and page by recordedAt", () => {
  const rows = eventRows([ev("e2", "upgraded", "professional", "2026-11-01T00:00:00Z", { previousPlan: "creator" }), ev("e1", "started", "creator", "2026-10-01T00:00:00Z")]);
  for (const r of rows) assert.deepEqual(keys(r), keys({ id: 1, subscriptionId: 1, event: 1, itemId: 1, previousItemId: 1, amountCents: 1, currency: 1, occurredAt: 1, recordedAt: 1 }));
  assert.deepEqual(rows[0].previousItemId, "lens:creator");
  assert.deepEqual(sinceSorted(rows, null).map((r) => r.id), ["e1", "e2"]);
  assert.deepEqual(sinceSorted(rows, "2026-10-15T00:00:00Z").map((r) => r.id), ["e2"]);
  assert.ok(parsePaging(new URLSearchParams("since=2026-10-01T00:00:00Z&limit=500"), true).ok);
  for (const q of ["since=today", "limit=0", "limit=501", "offset=x"]) assert.equal(parsePaging(new URLSearchParams(q), true).ok, false);
});

test("the subscription history trigger records every event the standard names", () => {
  const sql = readFileSync("prisma/migrations/20261226000000_nexboard_standard/migration.sql", "utf8");
  for (const e of ["started", "renewed", "upgraded", "downgraded", "cancel_requested", "ended", "payment_failed", "payment_recovered"]) assert.ok(sql.includes(`'${e}'`), e);
  assert.ok(/CREATE TRIGGER "Subscription_history" AFTER INSERT OR UPDATE ON "Subscription"/.test(sql));
  assert.ok(/INSERT INTO "SubscriptionEvent"[\s\S]*SELECT s\."id", 'started'/.test(sql), "backfill of paid subscriptions");
});
