import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { previewAllowed } from "./nexboardBusiness";

test("the preview link opens only when NexBoard signed it with the shared key and it has not expired", () => {
  const saved = process.env.NEXBOARD_API_KEY;
  process.env.NEXBOARD_API_KEY = "k";
  try {
    const now = 1_800_000_000_000;
    const exp = now / 1000 + 3600;
    const sig = createHmac("sha256", "k").update(`business-page:p1:${exp}`).digest("hex");
    assert.equal(previewAllowed("p1", String(exp), sig, now), true);
    assert.equal(previewAllowed("p2", String(exp), sig, now), false); // another page
    assert.equal(previewAllowed("p1", String(exp), sig, (exp + 1) * 1000), false); // expired
    assert.equal(previewAllowed("p1", String(now / 1000 + 2 * 86400), sig, now), false); // too far ahead
    assert.equal(previewAllowed("p1", String(exp), "00", now), false);
    assert.equal(previewAllowed("p1", String(exp), undefined, now), false);
    delete process.env.NEXBOARD_API_KEY;
    assert.equal(previewAllowed("p1", String(exp), sig, now), false); // no key: never opens
  } finally {
    if (saved === undefined) delete process.env.NEXBOARD_API_KEY;
    else process.env.NEXBOARD_API_KEY = saved;
  }
});
