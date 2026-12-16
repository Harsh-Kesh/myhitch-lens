import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { canChangeRole, isLecturer, needsInstitutionReview, roleCan, ROLE_LABELS } from "../institutionRules";
import { chatOpen, cleanMessage, cleanResearchAreas, isLive, MAX_MESSAGE_CHARS, parseRequestInput, unreadCount } from "./supervisionRules";

describe("supervision requests", () => {
  it("needs a topic and a short introduction", () => {
    assert.equal(parseRequestInput({ topic: "", message: "x".repeat(30) }).ok, false);
    assert.equal(parseRequestInput({ topic: "Coastal erosion", message: "too short" }).ok, false);
    const r = parseRequestInput({ topic: "  Coastal   erosion  ", message: "  I'm a Masters student working on coastal erosion.  " });
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.topic, "Coastal erosion");
      assert.equal(r.value.message, "I'm a Masters student working on coastal erosion.");
    }
  });

  it("opens the chat only while supervising", () => {
    assert.equal(chatOpen("accepted"), true);
    for (const s of ["pending", "declined", "cancelled", "ended"]) assert.equal(chatOpen(s), false);
  });

  it("blocks a second request to the same lecturer while one is waiting or running", () => {
    assert.equal(isLive("pending"), true);
    assert.equal(isLive("accepted"), true);
    assert.equal(isLive("declined"), false);
    assert.equal(isLive("ended"), false);
  });
});

describe("chat messages", () => {
  it("trims and caps a message, and refuses an empty one", () => {
    assert.equal(cleanMessage("  hello \r\n there  "), "hello \n there");
    assert.equal(cleanMessage("   "), null);
    assert.equal(cleanMessage(42), null);
    assert.equal(cleanMessage("a".repeat(MAX_MESSAGE_CHARS + 50))?.length, MAX_MESSAGE_CHARS);
  });

  it("counts only the other person's messages after the last read", () => {
    const t = (min: number) => new Date(Date.UTC(2026, 11, 15, 10, min));
    const msgs = [
      { authorId: "lec", createdAt: t(1) },
      { authorId: "stu", createdAt: t(2) },
      { authorId: "lec", createdAt: t(3) },
    ];
    assert.equal(unreadCount(msgs, "stu", null), 2);
    assert.equal(unreadCount(msgs, "stu", t(2)), 1);
    assert.equal(unreadCount(msgs, "lec", t(0)), 1);
  });
});

describe("research areas", () => {
  it("dedupes, trims and caps the list", () => {
    assert.deepEqual(cleanResearchAreas("marine ecology, Remote sensing, marine Ecology, ,"), ["marine ecology", "Remote sensing"]);
    assert.equal(cleanResearchAreas(Array.from({ length: 20 }, (_, i) => `area ${i}`)).length, 10);
    assert.deepEqual(cleanResearchAreas(null), []);
  });
});

describe("the lecturer role", () => {
  it("is a supervisor without Institution Console rights", () => {
    assert.equal(isLecturer("lecturer"), true);
    assert.equal(isLecturer("staff"), false);
    assert.equal(roleCan("lecturer", "view_console"), false);
    assert.equal(ROLE_LABELS.lecturer, "Lecturer");
  });

  it("is managed by admins like staff", () => {
    const admin = { userId: "a", role: "admin" as const };
    assert.equal(canChangeRole(admin, { userId: "s", role: "staff" }, "lecturer"), true);
    assert.equal(canChangeRole(admin, { userId: "l", role: "lecturer" }, "student"), true);
    assert.equal(canChangeRole({ userId: "l", role: "lecturer" }, { userId: "s", role: "student" }, null), false);
  });

  it("follows the staff review rule", () => {
    assert.equal(needsInstitutionReview("lecturer", { studentsNeedApproval: true, staffNeedApproval: false }), false);
    assert.equal(needsInstitutionReview("lecturer", { studentsNeedApproval: false, staffNeedApproval: true }), true);
  });
});
