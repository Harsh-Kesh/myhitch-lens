import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { backoffMinutes, groupByUser } from "./outbox";
import { sendEmail } from "./resend";
import { escapeHtml, MAX_ITEMS, renderAcademicRejectionEmail, renderInviteEmail, renderUpdatesEmail, updateKind } from "./templates";

const origin = "https://dev.myhitchlens.com.au";
const at = (m: number) => new Date(Date.UTC(2026, 11, 14, 10, m));

describe("updateKind", () => {
  it("sends each kind of update to its page", () => {
    assert.equal(updateKind("publish", "x").path, "/author-dashboard");
    assert.equal(updateKind("appeal", "x").path, "/trust-safety");
    assert.equal(updateKind("bid", "x").path, "/panel");
    assert.equal(updateKind("exchange_approved", "x").path, "/exchange");
    assert.equal(updateKind("verification", "x").path, "/profile");
  });

  it("reads system updates by their words", () => {
    assert.equal(updateKind("system", "Uni is approved for Lens Academic. Accept the Owner invitation in the Institution Console to set it up.").path, "/institution");
    assert.equal(updateKind("system", "Uni approved you. Your Student Dashboard is ready.").path, "/student");
    assert.equal(updateKind("system", "Your supervisor left a comment on your paper in the Research Studio.").path, "/research");
    assert.equal(updateKind("system", "Something else happened.").path, "/auth/landing");
  });
});

describe("renderUpdatesEmail", () => {
  const base = { origin, to: "kim@uni.edu.au", name: "Kim Lee", unsubscribeUrl: `${origin}/api/email/unsubscribe?u=1&s=2` };

  it("one update: its own subject and button", () => {
    const r = renderUpdatesEmail({ ...base, items: [{ type: "publish", text: 'Your article "Rain" is live. Well done!', createdAt: at(1) }] });
    assert.equal(r.subject, 'Your article "Rain" is live');
    assert.match(r.html, /See your article/);
    assert.match(r.html, /https:\/\/dev\.myhitchlens\.com\.au\/author-dashboard/);
    assert.match(r.html, /Hi Kim,/);
    assert.match(r.text, /Stop these emails: https:\/\/dev\.myhitchlens\.com\.au\/api\/email\/unsubscribe/);
  });

  it("several updates: counted, newest first, the rest summed up", () => {
    const items = Array.from({ length: MAX_ITEMS + 3 }, (_, i) => ({ type: "system", text: `Update number ${i}`, createdAt: at(i) }));
    const r = renderUpdatesEmail({ ...base, items });
    assert.equal(r.subject, `You have ${MAX_ITEMS + 3} new updates on Lens`);
    assert.match(r.html, /And 3 more waiting for you in Lens/);
    assert.ok(r.html.indexOf(`Update number ${MAX_ITEMS + 2}`) < r.html.indexOf(`Update number ${MAX_ITEMS + 1}`));
    assert.doesNotMatch(r.html, /Update number 0</);
  });

  it("escapes what people wrote", () => {
    const r = renderUpdatesEmail({ ...base, name: "<b>Kim</b>", items: [{ type: "rejected", text: 'Your article "<script>x</script>" was rejected', createdAt: at(1) }] });
    assert.doesNotMatch(r.html, /<script>/);
    assert.match(r.html, /&lt;script&gt;/);
    assert.match(r.html, /Hi there,/); // not a name
  });
});

describe("renderInviteEmail", () => {
  const base = { origin, to: "jo@gmail.com", institution: "Uni of Testing", invitedBy: "Dr Ann Park", expiresAt: new Date(Date.UTC(2027, 0, 13)) };

  it("student: sign in as a student, with the university's link", () => {
    const r = renderInviteEmail({ ...base, role: "student", acceptUrl: `${origin}/auth/student?u=uni-of-testing` });
    assert.equal(r.subject, "Uni of Testing invited you to Lens Academic");
    assert.match(r.html, /Sign in as a student/);
    assert.match(r.html, /auth\/student\?u=uni-of-testing/);
    assert.match(r.html, /Dr Ann Park invited you/);
    assert.match(r.text, /13 January 2027/);
  });

  it("owner: no inviter, set it up", () => {
    const r = renderInviteEmail({ ...base, invitedBy: null, role: "owner", acceptUrl: `${origin}/auth/login?next=%2Finstitution` });
    assert.match(r.subject, /is approved: set up Lens Academic/);
    assert.match(r.html, /Accept the invitation/);
    assert.match(r.html, /Owner invitation/);
    assert.match(r.text, /business profile/);
  });

  it("staff: named role, a password and no business details", () => {
    const r = renderInviteEmail({ ...base, role: "editor", acceptUrl: `${origin}/auth/login?next=%2Finstitution` });
    assert.equal(r.subject, "Join Uni of Testing on Lens Academic as Editor");
    assert.match(r.text, /no business details/);
    assert.doesNotMatch(r.text, /business profile/);
  });
});

describe("outbox helpers", () => {
  it("groups updates by account", () => {
    const g = groupByUser([
      { id: "1", userId: "a", type: "system", text: "one", createdAt: at(1) },
      { id: "2", userId: "b", type: "system", text: "two", createdAt: at(2) },
      { id: "3", userId: "a", type: "publish", text: "three", createdAt: at(3) },
    ]);
    assert.deepEqual([...g.keys()], ["a", "b"]);
    assert.equal(g.get("a")?.length, 2);
  });

  it("backs off 1, 2, 4 … 32 minutes", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(backoffMinutes), [1, 2, 4, 8, 16, 32, 32]);
  });

  it("escapeHtml", () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

function restore(v: string | undefined) {
  if (v === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = v;
}

describe("sendEmail", () => {
  const email = { to: "kim@uni.edu.au", subject: "Hi", html: "<p>Hi</p>", text: "Hi", idempotencyKey: "lens-1", unsubscribeUrl: "https://x/u" };

  it("does nothing without a key", async () => {
    const before = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    let called = false;
    const r = await sendEmail(email, (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch);
    restore(before);
    assert.equal(called, false);
    assert.deepEqual(r, { ok: false, error: "not_configured", retry: true, stop: true });
  });

  it("sends the key, idempotency key and unsubscribe headers; reads the id", async () => {
    const before = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "re_test_only";
    let seen: { headers: Headers; body: Record<string, unknown> } | null = null;
    const r = await sendEmail(email, (async (_url: string, init: RequestInit) => {
      seen = { headers: new Headers(init.headers), body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }) as unknown as typeof fetch);
    restore(before);
    assert.deepEqual(r, { ok: true, id: "em_1" });
    assert.equal(seen!.headers.get("authorization"), "Bearer re_test_only");
    assert.equal(seen!.headers.get("idempotency-key"), "lens-1");
    assert.deepEqual(seen!.body.to, ["kim@uni.edu.au"]);
    assert.equal((seen!.body.headers as Record<string, string>)["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  });

  it("a rate limit stops the run; a bad address gives up on that one email", async () => {
    const before = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "re_test_only";
    const limited = await sendEmail(email, (async () => new Response(JSON.stringify({ name: "rate_limit_exceeded" }), { status: 429 })) as typeof fetch);
    const bad = await sendEmail(email, (async () => new Response(JSON.stringify({ name: "validation_error" }), { status: 422 })) as typeof fetch);
    restore(before);
    assert.deepEqual(limited, { ok: false, error: "rate_limit_exceeded", retry: true, stop: true });
    assert.deepEqual(bad, { ok: false, error: "validation_error", retry: false, stop: false });
  });
});

describe("renderAcademicRejectionEmail", () => {
  it("says why, escapes it, and links to a new request", () => {
    const r = renderAcademicRejectionEmail({ origin, to: "jo@vu.edu.au", institution: "Victoria University", note: "Sent without signing in <b>" });
    assert.equal(r.subject, "Your Lens Academic request for Victoria University was not approved");
    assert.match(r.html, /Sent without signing in &lt;b&gt;/);
    assert.doesNotMatch(r.html, /<b>/);
    assert.match(r.html, /dev\.myhitchlens\.com\.au\/academic\/request/);
    assert.match(r.text, /Why: Sent without signing in <b>/);
  });

  it("no note: no reasons box", () => {
    const r = renderAcademicRejectionEmail({ origin, to: "jo@vu.edu.au", institution: "Victoria University", note: null });
    assert.doesNotMatch(r.html, />Why</);
    assert.doesNotMatch(r.text, /Why:/);
  });
});
