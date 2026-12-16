import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { portalAccountsConfigured, readPortalAccountAnswer, requestPortalAccount, type PortalAccountRequest } from "@/lib/portalAccounts";
import { landingPath, signInFlow } from "@/lib/signInFlow";

const req: PortalAccountRequest = {
  email: "kim@student.zz.edu.au",
  flow: "student",
  organisation: { name: "ZZ University", slug: "zz-uni" },
  sign_in_url: "https://lens.test/auth/student?u=zz-uni",
};

describe("sign-in flow", () => {
  test("only Lens's three flows pass", () => {
    for (const f of ["student", "member", "business"]) assert.equal(signInFlow(f), f);
    // The old quick author sign-up is gone: authors give their business details.
    assert.equal(signInFlow("author"), "business");
    for (const f of ["", "Student", "admin", "business ", null, undefined]) assert.equal(signInFlow(f), null);
  });
  test("landing: the chosen door wins; with none, a student goes to /student", () => {
    assert.equal(landingPath("student", false, "/reader-dashboard"), "/student");
    assert.equal(landingPath("member", true, "/author-dashboard"), "/author-dashboard");
    assert.equal(landingPath("business", true, "/company"), "/company");
    assert.equal(landingPath(null, true, "/reader-dashboard"), "/student");
    assert.equal(landingPath(null, false, "/reader-dashboard"), "/reader-dashboard");
  });
});

describe("portal accounts answers", () => {
  test("known statuses", () => {
    for (const s of ["created", "resent", "exists"]) assert.deepEqual(readPortalAccountAnswer(200, { status: s }), { ok: true, status: s });
  });
  test("a 2xx without a known status is unavailable, not success", () => {
    const r = readPortalAccountAnswer(200, { status: "done" });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, "unavailable");
    assert.equal(readPortalAccountAnswer(201, null).ok, false);
  });
  test("errors keep known codes; unknown 5xx is unavailable, unknown 4xx invalid_request", () => {
    const a = readPortalAccountAnswer(401, { error: { code: "unauthorized", message: "bad token" } });
    assert.deepEqual(a, { ok: false, code: "unauthorized", status: 401, message: "bad token" });
    const b = readPortalAccountAnswer(502, { error: { code: "boom" } });
    assert.equal(!b.ok && b.code, "unavailable");
    const c = readPortalAccountAnswer(422, { error: { code: "weird", message: "Email is not allowed." } });
    assert.deepEqual(c, { ok: false, code: "invalid_request", status: 422, message: "Email is not allowed." });
  });
});

describe("portal accounts request", () => {
  const saved = { url: process.env.PORTAL_ACCOUNTS_URL, token: process.env.PORTAL_ACCOUNTS_TOKEN };
  beforeEach(() => {
    process.env.PORTAL_ACCOUNTS_URL = "https://portal.test/";
    process.env.PORTAL_ACCOUNTS_TOKEN = "tok_test";
  });
  afterEach(() => {
    if (saved.url === undefined) delete process.env.PORTAL_ACCOUNTS_URL;
    else process.env.PORTAL_ACCOUNTS_URL = saved.url;
    if (saved.token === undefined) delete process.env.PORTAL_ACCOUNTS_TOKEN;
    else process.env.PORTAL_ACCOUNTS_TOKEN = saved.token;
  });

  test("fails closed without a token, and never calls fetch", async () => {
    delete process.env.PORTAL_ACCOUNTS_TOKEN;
    assert.equal(portalAccountsConfigured(), false);
    let called = false;
    const r = await requestPortalAccount(req, { fetchImpl: (async () => ((called = true), new Response("{}"))) as typeof fetch });
    assert.equal(r.ok, false);
    assert.equal(called, false);
  });

  test("posts the contract's body with the token and idempotency key", async () => {
    assert.equal(portalAccountsConfigured(), true);
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ status: "created" }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await requestPortalAccount(req, { fetchImpl, idempotencyKey: "k1" });
    assert.deepEqual(r, { ok: true, status: "created" });
    assert.ok(seen);
    const s = seen as { url: string; init: RequestInit };
    assert.equal(s.url, "https://portal.test/api/lens/accounts");
    const headers = s.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer tok_test");
    assert.equal(headers["Idempotency-Key"], "k1");
    assert.deepEqual(JSON.parse(String(s.init.body)), req);
  });

  test("a network error or timeout is unavailable", async () => {
    const r = await requestPortalAccount(req, { fetchImpl: (async () => { throw new TypeError("network"); }) as typeof fetch });
    assert.equal(!r.ok && r.code, "unavailable");
    const slow = (async (_u: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
    const t = await requestPortalAccount(req, { fetchImpl: slow, timeoutMs: 20 });
    assert.equal(!t.ok && t.code, "unavailable");
  });
});
