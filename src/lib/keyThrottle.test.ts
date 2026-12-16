import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KeyThrottle, clientAddress } from "./keyThrottle";

describe("KeyThrottle", () => {
  it("locks a caller out after too many wrong keys, then lets it back in when the window ends", () => {
    const t = new KeyThrottle("test", 3, 60_000);
    const silence = console.warn;
    console.warn = () => {};
    try {
      t.fail("1.1.1.1", 0);
      t.fail("1.1.1.1", 1_000);
      assert.equal(t.retryAfter("1.1.1.1", 2_000), 0);
      t.fail("1.1.1.1", 2_000);
      assert.equal(t.retryAfter("1.1.1.1", 2_000), 58);
      assert.equal(t.retryAfter("2.2.2.2", 2_000), 0, "other callers are not affected");
      assert.equal(t.retryAfter("1.1.1.1", 60_000), 0, "the window has ended");
    } finally {
      console.warn = silence;
    }
  });

  it("clears the count on a right key", () => {
    const t = new KeyThrottle("test", 2, 60_000);
    t.fail("a", 0);
    t.succeed("a");
    t.fail("a", 1);
    assert.equal(t.retryAfter("a", 2), 0);
  });

  it("reads the caller's address from the proxy headers", () => {
    assert.equal(clientAddress(new Request("http://x", { headers: { "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1" } })), "9.9.9.9");
    assert.equal(clientAddress(new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 10.0.0.1" } })), "1.1.1.1");
    assert.equal(clientAddress(new Request("http://x")), "unknown");
  });
});
