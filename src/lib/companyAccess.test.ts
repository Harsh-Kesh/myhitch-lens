import assert from "node:assert/strict";
import { test } from "node:test";

import { accessForRole, companyCan, parseAccess, roleForAccess } from "./companyArticles";

const none = { canWrite: false, canReview: false, canMagazine: false, canAnalytics: false };

test("the owner can use every page", () => {
  for (const ability of ["team", "write", "review", "magazine", "analytics"] as const) {
    assert.equal(companyCan({ isAdmin: true, ...none }, ability), true);
  }
});

test("a team member gets only the pages the owner turned on, and never the team", () => {
  const m = { isAdmin: false, ...none, canReview: true, canAnalytics: true };
  assert.equal(companyCan(m, "review"), true);
  assert.equal(companyCan(m, "analytics"), true);
  assert.equal(companyCan(m, "write"), false);
  assert.equal(companyCan(m, "magazine"), false);
  assert.equal(companyCan({ isAdmin: false, canWrite: true, canReview: true, canMagazine: true, canAnalytics: true }, "team"), false);
});

test("access from the browser: only true counts", () => {
  assert.deepEqual(parseAccess({ canWrite: true, canReview: "true", canMagazine: 1, extra: true }), { ...none, canWrite: true });
  assert.deepEqual(parseAccess(null), none);
  assert.deepEqual(parseAccess("canWrite"), none);
});

test("roles and access line up for the MYHitch app", () => {
  assert.equal(roleForAccess({ ...none, canReview: true }), "editor");
  assert.equal(roleForAccess({ ...none, canWrite: true, canMagazine: true }), "author");
  assert.equal(accessForRole("editor").canReview, true);
  assert.equal(accessForRole("author").canWrite, true);
  assert.equal(accessForRole("author").canReview, false);
});
