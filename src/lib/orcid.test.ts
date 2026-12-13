import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeOrcid, orcidCheckDigit } from "./orcid";

describe("ORCID iDs", () => {
  it("computes the checksum", () => {
    assert.equal(orcidCheckDigit("000000021825009"), "7");
    assert.equal(orcidCheckDigit("000000021694233"), "X");
  });

  it("normalises valid iDs in any common form", () => {
    assert.equal(normalizeOrcid("0000-0002-1825-0097"), "0000-0002-1825-0097");
    assert.equal(normalizeOrcid("https://orcid.org/0000-0002-1825-0097"), "0000-0002-1825-0097");
    assert.equal(normalizeOrcid("0000000218250097"), "0000-0002-1825-0097");
    assert.equal(normalizeOrcid(" 0000-0002-1694-233x "), "0000-0002-1694-233X");
  });

  it("refuses bad shapes and checksums", () => {
    assert.equal(normalizeOrcid("0000-0002-1825-0098"), null);
    assert.equal(normalizeOrcid("0000-0002-1825"), null);
    assert.equal(normalizeOrcid("abcd-0002-1825-0097"), null);
    assert.equal(normalizeOrcid(""), null);
  });
});
