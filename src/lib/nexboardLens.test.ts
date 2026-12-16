import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@/generated/prisma/client";
import { GET as countsGet } from "@/app/api/nexboard/counts/route";
import { parseCountsRange } from "./nexboardApi";
import { COUNT_MEASURES, MAGAZINE_CAP, TEST_OR_STAFF_EMAIL, lensCounts, lensDashboard, magazineArticles, magazineBodies, type Db } from "./nexboardLens";

/** A stand-in client: answers each query by a word in its text, and records the queries. */
function fake(answers: Record<string, unknown[]>) {
  const seen: Prisma.Sql[] = [];
  const db: Db = {
    async $queryRaw<T>(s: Prisma.Sql) {
      seen.push(s);
      const hit = Object.entries(answers).find(([k]) => s.text.includes(k));
      return (hit ? hit[1] : []) as T;
    },
  };
  return { db, seen };
}

const period = { from: "2026-11-01", to: "2026-11-30", prevFrom: "2026-10-02", prevTo: "2026-10-31" };
const at = new Date("2026-11-05T01:02:03.000Z");

describe("lensDashboard", () => {
  const answers = {
    "c.name as category": [{ id: "a1", slug: "s", title: "T", category: "News", contentType: "Blog", status: "published", premium: false, featured: true, authorId: "u1", views: BigInt(5), likes: 2, shares: 1, createdAt: at, submittedAt: null, publishedAt: at, format: "standalone", template: "academic_research", templateVersion: null, language: "en", cur: BigInt(3), prev: 1 }],
    generate_series: [{ day: "2026-11-01", views: BigInt(1), readers: 1, likes: 0, comments: 0, bookmarks: 0, shares: 0, follows: 0, signups: 0, published: 0, fees: 0.5, authorEarnings: 2 }],
    "count(distinct u)": [{ cur: BigInt(4), prev: 2 }],
    "p.country": [{ id: "u1", name: "Ann", country: null, tier: "gold", verified: true, joined: at }],
    '"cancelAtPeriodEnd"': [{ plan: "creator", interval: "month", status: "active", cancelling: false, extraSeats: 0 }],
    '"plagiarismPassed"': [{ articleId: "a1", state: "completed", passed: true, plagiarismPassed: null, aiPassed: false, createdAt: at }],
    '"agreedBrandName" as brand': [{ id: "d1", articleId: "a1", type: "sponsorship", status: "published", expected: null, agreed: new Prisma.Decimal("12.5"), brand: "Acme", createdAt: at }],
    "as total": [{ total: BigInt(9), readers: 5, authors: 2, companies: 1 }],
    openAppeals: [{ openAppeals: 1, openFlags: BigInt(2), suspended: 0 }],
    'select name from "Category"': [{ name: "News" }, { name: "Tech" }],
  };

  it("returns exactly the ten documented keys, as plain JSON (no BigInt, Decimal or Date left)", async () => {
    const out = await lensDashboard(fake(answers).db, period);
    assert.deepEqual(Object.keys(out), ["days", "readers", "articles", "writers", "subscriptions", "reviews", "deals", "people", "attention", "categories"]);
    assert.deepEqual(JSON.parse(JSON.stringify(out)), out); // JSON.stringify throws on BigInt
    assert.deepEqual(out.readers, { cur: 4, prev: 2 });
    assert.equal(out.articles[0].createdAt, "2026-11-05T01:02:03.000Z");
    assert.equal(out.articles[0].submittedAt, null);
    assert.deepEqual(out.articles[0].win, { cur: 3, prev: 1 });
    // contract 13zz11, Part 3
    assert.equal(out.articles[0].format, "standalone");
    assert.equal(out.articles[0].template, "academic_research");
    assert.equal(out.articles[0].templateVersion, null);
    assert.equal(out.articles[0].language, "en");
    assert.equal(out.deals[0].agreed, 12.5);
    assert.equal(out.deals[0].expected, null);
    assert.deepEqual(out.people, { total: 9, readers: 5, authors: 2, companies: 1 });
    assert.equal(out.attention.openFlags, 2);
    assert.deepEqual(out.categories, ["News", "Tech"]);
  });

  it("writers carry no email or other personal field", async () => {
    const out = await lensDashboard(fake(answers).db, period);
    assert.deepEqual(Object.keys(out.writers[0]), ["id", "name", "country", "tier", "verified", "joined"]);
  });

  it("passes the dates to every query as values, never in the SQL text", async () => {
    const { db, seen } = fake(answers);
    await lensDashboard(db, period);
    assert.equal(seen.length, 10);
    for (const s of seen) assert.ok(!s.text.includes("2026-"));
    assert.ok(seen.some((s) => s.values.includes("2026-10-02")));
  });
});

describe("magazine", () => {
  const row = { id: "a1", slug: "s", title: "T", summary: "S", content: "C", category: "News", author: "Ann", plan: null, status: "published", lane: "public", publishedAt: at, featured: 2, exBrand: "Acme", exValue: new Prisma.Decimal("100.00"), exAt: at, bpCreative: { brandName: "B", amount: 5 }, bpAt: null };

  it("rows have exactly the documented fields; dates ISO, exValue a number", async () => {
    const { db } = fake({ "select a.id": [row], "count(*) as n": [{ n: BigInt(1) }] });
    const { data, meta } = await magazineArticles(db, "2026-11-01", "2026-11-30", []);
    assert.deepEqual(Object.keys(data[0]), ["id", "slug", "title", "summary", "content", "category", "author", "plan", "status", "lane", "publishedAt", "featured", "exBrand", "exValue", "exAt", "bpCreative", "bpAt"]);
    assert.equal(data[0].exValue, 100);
    assert.equal(data[0].publishedAt, "2026-11-05T01:02:03.000Z");
    assert.equal(data[0].bpAt, null);
    assert.deepEqual(data[0].bpCreative, { brandName: "B", amount: 5 });
    assert.deepEqual(meta, { total: 1, capped: false });
    JSON.stringify(data);
  });

  it("capped is true only above the cap, and the query is limited", async () => {
    const atCap = fake({ "select a.id": [row], "count(*) as n": [{ n: BigInt(MAGAZINE_CAP) }] });
    assert.equal((await magazineArticles(atCap.db, "2026-11-01", "2026-11-30", [])).meta.capped, false);
    assert.ok(atCap.seen[0].values.includes(MAGAZINE_CAP));
    const over = fake({ "select a.id": [row], "count(*) as n": [{ n: BigInt(MAGAZINE_CAP + 1) }] });
    assert.deepEqual((await magazineArticles(over.db, "2026-11-01", "2026-11-30", [])).meta, { total: MAGAZINE_CAP + 1, capped: true });
  });

  it("`also` adds an id clause only when ids are given", async () => {
    const none = fake({ "count(*) as n": [{ n: 0 }] });
    await magazineArticles(none.db, "2026-11-01", "2026-11-30", []);
    assert.ok(!none.seen[0].text.includes("any("));
    const some = fake({ "count(*) as n": [{ n: 0 }] });
    await magazineArticles(some.db, "2026-11-01", "2026-11-30", ["x", "y"]);
    assert.ok(some.seen[0].text.includes("any("));
    assert.ok(some.seen[0].values.some((v) => Array.isArray(v) && v.join() === "x,y"));
  });

  it("bodies are {id, content}", async () => {
    const { db } = fake({ "select a.id, a.content": [{ id: "a1", content: "<p>x</p>", extra: "no" }] });
    assert.deepEqual(await magazineBodies(db, ["a1"]), [{ id: "a1", content: "<p>x</p>" }]);
  });

  it("never carries Lens Academic-only or NexBoard-rejected articles, in the list, its count or the bodies", async () => {
    const list = fake({ "count(*) as n": [{ n: 0 }] });
    await magazineArticles(list.db, "2026-11-01", "2026-11-30", ["x"]);
    const bodies = fake({});
    await magazineBodies(bodies.db, ["x"]);
    for (const s of [...list.seen, ...bodies.seen]) {
      assert.ok(s.text.includes('a."academicOnly" = false'));
      assert.ok(s.text.includes('"NexboardReview"') && s.text.includes("'rejected'"));
    }
  });
});

// NexBoard plan 13zz41: counts_v1 (standard "Accounts and sign-ups")
describe("counts", () => {
  it("rows are {day, country, measure, n} as plain JSON; staff are left out, companies and institutions are business accounts", async () => {
    const { db, seen } = fake({ "'end_users'": [{ day: "2026-12-01", measure: "business_accounts", country: "AU", n: BigInt(2) }, { day: "2026-12-01", measure: "end_users", country: null, n: 3 }] });
    const out = await lensCounts(db, { from: "2026-12-01", to: "2026-12-16" });
    assert.deepEqual(out, [{ day: "2026-12-01", country: "AU", measure: "business_accounts", n: 2 }, { day: "2026-12-01", country: null, measure: "end_users", n: 3 }]);
    const sql = seen[0].text;
    assert.ok(sql.includes("not in ('editor', 'admin')") && sql.includes('"Organization"') && sql.includes('"Institution"'));
    assert.ok(sql.includes("'Australia/Sydney'") && sql.includes("order by d, measure, country"));
    assert.deepEqual(COUNT_MEASURES, ["end_users", "business_accounts"]);
  });

  it("test-domain and MYHitch staff emails are left out; ordinary and deleted accounts still count", async () => {
    const isTestOrStaff = (email: string) => new RegExp(TEST_OR_STAFF_EMAIL).test(email.toLowerCase());
    for (const e of ["ann@example.com", "a@EXAMPLE.org", "b@test.com", "c@mailinator.com", "d@yopmail.com", "e@shop.test", "f@x.example", "g@y.invalid", "h@app.localhost", "ann+test1@gmail.com", "Sam@MYHitch.com.au"])
      assert.ok(isTestOrStaff(e), e);
    for (const e of ["ann@gmail.com", "test@uni.edu.au", "ann@example.com.au", "ann@notexample.com", "ann@test.co", "a+news@x.com", "ann@myhitch.com"])
      assert.ok(!isTestOrStaff(e), e);
    // the query applies the same pattern, to every person row; a deleted account's scrubbed email (deleted.invalid) is not checked
    const { db, seen } = fake({});
    await lensCounts(db, { from: "2026-12-01", to: "2026-12-16" });
    assert.ok(seen[0].values.includes(TEST_OR_STAFF_EMAIL));
    assert.ok(seen[0].text.includes('u."deletedAt" is not null or lower(u.email) !~'));
    assert.ok(isTestOrStaff("deleted-u1@deleted.invalid"));
  });

  it("country falls back from the profile country to an ABN, then a +61 phone; never a default", async () => {
    const { db, seen } = fake({});
    await lensCounts(db, { from: "2026-12-01", to: "2026-12-16" });
    const sql = seen[0].text;
    const order = ["coalesce(p.country, '') <> ''", "coalesce(trim(p.abn), '') <> '' then 'AU'", `like '+61%') then 'AU'`].map((s) => sql.indexOf(s));
    assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], "profile country, then ABN, then phone");
    assert.ok(sql.includes(`case when coalesce(trim(abn), '') <> '' then 'AU' end from "Organization"`));
    assert.ok(!/\belse\b/.test(sql), "no default country");
  });

  it("range: both dates or neither (the 30 days ending today in Sydney), at most 400 days apart", () => {
    const q = (s: string) => parseCountsRange(new URLSearchParams(s), new Date("2026-12-15T14:00:00Z")); // 16 Dec in Sydney
    assert.deepEqual(q(""), { ok: true, value: { from: "2026-11-17", to: "2026-12-16" } });
    assert.ok(q("from=2025-11-01&to=2026-12-06").ok); // 400 apart
    for (const bad of ["from=2025-11-01&to=2026-12-07", "from=2026-12-01", "from=2026-12-02&to=2026-12-01", "from=2026-02-30&to=2026-03-01"]) assert.equal(q(bad).ok, false);
  });

  it("the route answers 401 without the key and 400 on a bad range, before reading anything", async () => {
    const saved = process.env.NEXBOARD_API_KEY;
    const info = console.info;
    console.info = () => {};
    try {
      process.env.NEXBOARD_API_KEY = "s3cret";
      const call = (qs: string, key?: string) => countsGet(new Request(`http://lens.test/api/nexboard/counts?${qs}`, { headers: key ? { "x-api-key": key } : {} }));
      const denied = await call("from=2026-12-01&to=2026-12-16");
      assert.equal(denied.status, 401);
      assert.deepEqual(await denied.json(), { error: "Unauthorized" });
      const bad = await call("from=2024-01-01&to=2026-12-16", "s3cret");
      assert.equal(bad.status, 400);
      assert.equal(typeof (await bad.json()).error, "string");
      assert.equal(bad.headers.get("cache-control"), "no-store");
    } finally {
      console.info = info;
      if (saved === undefined) delete process.env.NEXBOARD_API_KEY;
      else process.env.NEXBOARD_API_KEY = saved;
    }
  });
});
