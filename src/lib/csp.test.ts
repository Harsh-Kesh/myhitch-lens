import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { buildCsp, cspHeaderName, cspMode, makeNonce } from "./csp";

describe("csp", () => {
  afterEach(() => {
    delete process.env.LENS_CSP;
  });

  it("reports by default, enforces or turns off only when asked", () => {
    assert.equal(cspMode(), "report");
    process.env.LENS_CSP = " Enforce ";
    assert.equal(cspMode(), "enforce");
    process.env.LENS_CSP = "off";
    assert.equal(cspMode(), "off");
    process.env.LENS_CSP = "nonsense";
    assert.equal(cspMode(), "report");
    assert.equal(cspHeaderName("enforce"), "Content-Security-Policy");
    assert.equal(cspHeaderName("report"), "Content-Security-Policy-Report-Only");
  });

  it("locks scripts to the nonce, without eval outside development", () => {
    const nonce = makeNonce();
    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/);
    assert.notEqual(nonce, makeNonce());
    const prod = buildCsp(nonce, false);
    assert.match(prod, new RegExp(`script-src 'self' 'nonce-${nonce.replace(/[+/]/g, "\\$&")}' 'strict-dynamic';`));
    assert.doesNotMatch(prod, /unsafe-eval/);
    assert.match(prod, /object-src 'none'/);
    assert.match(prod, /frame-ancestors 'self'/);
    assert.match(buildCsp(nonce, true), /'unsafe-eval'/);
  });
});
