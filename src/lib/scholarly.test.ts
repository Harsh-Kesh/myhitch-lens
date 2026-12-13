import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  articleIdFromOai,
  crossrefDepositXml,
  decodeToken,
  doiFor,
  dublinCoreXml,
  encodeToken,
  isDoiPrefix,
  oaiIdentifier,
  parseOaiDate,
  splitName,
  xmlEscape,
  type ScholarlyArticle,
} from "./scholarly";

const article: ScholarlyArticle = {
  id: "cmabc123XYZ",
  slug: "ai-in-logistics",
  title: "AI & logistics: <a> study",
  summary: "We look at \"routing\".",
  author: { name: "Jane Q Smith", orcid: "0000-0002-1825-0097" },
  institution: { name: "Southern Coast University", slug: "scu" },
  department: "School of Engineering",
  contentType: "Research Paper",
  language: "en",
  license: "cc_by",
  publishedAt: new Date("2026-12-01T10:00:00Z"),
  updatedAt: new Date("2026-12-02T10:00:00Z"),
  url: "https://lens.example/article?id=ai-in-logistics",
  doi: "10.5555/lens.cmabc123xyz",
  tags: ["AI", "Logistics"],
};

describe("xml", () => {
  it("escapes markup and drops control characters", () => {
    assert.equal(xmlEscape(`a<b>&"c'\u0001`), "a&lt;b&gt;&amp;&quot;c&apos;");
  });
});

describe("DOIs", () => {
  it("builds lowercase suffixes from the id", () => {
    assert.equal(doiFor("10.5555", "cmABC_123-x"), "10.5555/lens.cmabc123x");
    assert.equal(isDoiPrefix("10.5555"), true);
    assert.equal(isDoiPrefix("10.55"), false);
    assert.equal(isDoiPrefix("11.5555"), false);
  });

  it("splits names", () => {
    assert.deepEqual(splitName("Jane Q Smith"), { given: "Jane Q", surname: "Smith" });
    assert.deepEqual(splitName("Plato"), { given: null, surname: "Plato" });
  });

  it("writes a Crossref deposit with escaped values", () => {
    const xml = crossrefDepositXml(article, {
      doi: "10.5555/lens.cmabc123xyz",
      batchId: "lens-1",
      depositor: { name: "MYHitch", email: "doi@example.com" },
      registrant: "MYHitch",
      now: new Date("2026-12-13T01:02:03Z"),
    });
    assert.match(xml, /<doi_batch version="5\.3\.1"/);
    assert.match(xml, /<timestamp>20261213010203<\/timestamp>/);
    assert.match(xml, /<title>AI &amp; logistics: &lt;a&gt; study<\/title>/);
    assert.match(xml, /<given_name>Jane Q<\/given_name>/);
    assert.match(xml, /<surname>Smith<\/surname>/);
    assert.match(xml, /<ORCID>https:\/\/orcid.org\/0000-0002-1825-0097<\/ORCID>/);
    assert.match(xml, /<doi>10\.5555\/lens\.cmabc123xyz<\/doi>/);
    assert.match(xml, /<month>12<\/month>\s*<day>1<\/day>\s*<year>2026<\/year>/);
    assert.doesNotMatch(xml, /<a>/);
  });
});

describe("Dublin Core and OAI-PMH", () => {
  it("writes a record", () => {
    const dc = dublinCoreXml(article);
    assert.match(dc, /<dc:title>AI &amp; logistics: &lt;a&gt; study<\/dc:title>/);
    assert.match(dc, /<dc:subject>AI<\/dc:subject>/);
    assert.match(dc, /<dc:identifier>https:\/\/doi.org\/10\.5555\/lens\.cmabc123xyz<\/dc:identifier>/);
    assert.match(dc, /<dc:publisher>Southern Coast University \(MYHitch Lens\)<\/dc:publisher>/);
    assert.match(dc, /<dc:date>2026-12-01<\/dc:date>/);
  });

  it("round-trips identifiers and tokens", () => {
    assert.equal(articleIdFromOai(oaiIdentifier("abc123")), "abc123");
    assert.equal(articleIdFromOai("oai:other:abc"), null);
    const t = { offset: 100, set: "scu", from: "2026-01-01", until: "" };
    assert.deepEqual(decodeToken(encodeToken(t)), t);
    assert.equal(decodeToken("not-a-token"), null);
    assert.equal(decodeToken(Buffer.from(JSON.stringify({ offset: -1, set: "", from: "", until: "" })).toString("base64url")), null);
  });

  it("parses OAI dates", () => {
    assert.equal(parseOaiDate("2026-12-01", false)?.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(parseOaiDate("2026-12-01", true)?.toISOString(), "2026-12-01T23:59:59.999Z");
    assert.equal(parseOaiDate("2026-12-01T05:06:07Z", false)?.toISOString(), "2026-12-01T05:06:07.000Z");
    assert.equal(parseOaiDate("2026-13-01", false), null);
    assert.equal(parseOaiDate("yesterday", false), null);
  });
});
