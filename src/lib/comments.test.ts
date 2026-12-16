import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { canDeleteComment } from "./comments";
import { auditSummary } from "./staffAudit";

describe("canDeleteComment", () => {
  const comment = { userId: "writer" };
  const article = { authorId: "author", ownerId: "owner" };

  it("lets the commenter, the article's author and owner, and staff delete", () => {
    assert.equal(canDeleteComment({ id: "writer", role: "reader" }, comment, article), true);
    assert.equal(canDeleteComment({ id: "author", role: "author" }, comment, article), true);
    assert.equal(canDeleteComment({ id: "owner", role: "corporate" }, comment, article), true);
    assert.equal(canDeleteComment({ id: "ed", role: "editor" }, comment, article), true);
    assert.equal(canDeleteComment({ id: "ad", role: "admin" }, comment, article), true);
  });

  it("refuses anyone else, and signed-out visitors", () => {
    assert.equal(canDeleteComment({ id: "someone", role: "author" }, comment, article), false);
    assert.equal(canDeleteComment(null, comment, article), false);
  });

  it("does not treat a missing owner as a match", () => {
    assert.equal(canDeleteComment({ id: "someone", role: "reader" }, comment, { authorId: "author", ownerId: null }), false);
  });
});

describe("auditSummary", () => {
  it("joins the parts on one line and drops empty ones", () => {
    assert.equal(auditSummary("Title", null, "  a\n  reason  ", ""), "Title · a reason");
  });

  it("is null when there is nothing to say", () => {
    assert.equal(auditSummary(null, undefined, "   "), null);
  });

  it("caps long text at 500 characters", () => {
    const s = auditSummary("x".repeat(900));
    assert.equal(s?.length, 500);
    assert.ok(s?.endsWith("…"));
  });
});
