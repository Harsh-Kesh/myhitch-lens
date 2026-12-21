import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanToken, hashToken, newToken, normaliseEmail, passwordProblem, PASSWORD_MIN, setPasswordPath } from "./teamLoginRules";

test("passwords: long enough, not the email, not one repeated character", () => {
  assert.equal(passwordProblem("short", "a@b.co"), `Use at least ${PASSWORD_MIN} characters.`);
  assert.equal(passwordProblem("x".repeat(201), "a@b.co"), "Use at most 200 characters.");
  assert.equal(passwordProblem("          ", "a@b.co"), "The password can't be only spaces.");
  assert.match(passwordProblem("Jane.Doe@Example.com", "jane.doe@example.com") ?? "", /email/);
  assert.match(passwordProblem("janedoe1234", "janedoe1234@example.com") ?? "", /email/);
  assert.match(passwordProblem("aaaaaaaaaaaa", "a@b.co") ?? "", /repeated/);
  assert.equal(passwordProblem("correct horse battery", "a@b.co"), null);
});

test("tokens: random, URL-safe, stored only as a hash", () => {
  const a = newToken();
  const b = newToken();
  assert.notEqual(a, b);
  assert.equal(cleanToken(a), a);
  assert.equal(hashToken(a).length, 64);
  assert.notEqual(hashToken(a), a);
  assert.equal(hashToken(a), hashToken(a));
});

test("tokens from a link: anything else is refused before the database", () => {
  assert.equal(cleanToken(undefined), null);
  assert.equal(cleanToken(""), null);
  assert.equal(cleanToken("abc"), null);
  assert.equal(cleanToken("' OR 1=1 --".padEnd(43, "x")), null);
  assert.equal(cleanToken(["x".repeat(43)]), null);
});

test("emails are compared lower-case and trimmed; links carry the token encoded", () => {
  assert.equal(normaliseEmail("  Jane@Example.COM "), "jane@example.com");
  assert.equal(normaliseEmail(42), "");
  const token = newToken();
  assert.equal(setPasswordPath(token), `/team-login/set-password?token=${token}`);
});
