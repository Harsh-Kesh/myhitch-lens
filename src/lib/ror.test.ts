import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  domainFitsInstitution,
  institutionDetail,
  isEligible,
  normalizeRorId,
  rankInstitutions,
  rorQueries,
  rorSearchUrl,
  rorTypesFor,
  toRorInstitution,
  type RorInstitution,
} from "./ror";

/** A trimmed ROR v2 record, shaped like the API's answer for Monash University. */
const monash = {
  id: "https://ror.org/02bfwt286",
  names: [
    { lang: null, types: ["acronym"], value: "MU" },
    { lang: "en", types: ["ror_display", "label"], value: "Monash University" },
  ],
  locations: [{ geonames_id: 2171507, geonames_details: { country_code: "AU", country_name: "Australia", country_subdivision_name: "Victoria", name: "Clayton" } }],
  links: [
    { type: "website", value: "https://www.monash.edu" },
    { type: "wikipedia", value: "http://en.wikipedia.org/wiki/Monash_University" },
  ],
  domains: ["monash.edu"],
  status: "active",
  types: ["education", "funder"],
};

function inst(name: string, otherNames: string[] = [], over: Partial<RorInstitution> = {}): RorInstitution {
  return {
    id: "0" + name.toLowerCase().replace(/[^a-z]/g, "").padEnd(6, "x").slice(0, 6) + "11",
    name,
    otherNames,
    acronym: null,
    city: null,
    state: null,
    countryCode: "AU",
    website: null,
    domains: [],
    types: ["education"],
    status: "active",
    ...over,
  };
}

describe("ROR ids", () => {
  it("takes the id in any of its forms", () => {
    assert.equal(normalizeRorId("https://ror.org/02bfwt286"), "02bfwt286");
    assert.equal(normalizeRorId(" ror.org/02BFWT286 "), "02bfwt286");
    assert.equal(normalizeRorId("02bfwt286"), "02bfwt286");
  });

  it("refuses what is not a ROR id", () => {
    assert.equal(normalizeRorId(""), null);
    assert.equal(normalizeRorId("12bfwt286"), null);
    assert.equal(normalizeRorId("02bfwt28"), null);
    assert.equal(normalizeRorId("https://evil.example/02bfwt286"), null);
  });
});

describe("ROR searches", () => {
  it("searches the words as typed and as prefixes", () => {
    assert.deepEqual(rorQueries("Mona"), { exact: "mona", prefix: "mona*" });
    assert.deepEqual(rorQueries("  Univ of  Melb "), { exact: "univ of melb", prefix: "univ* of* melb*" });
  });

  it("drops ROR's query operators so typing can't change the search", () => {
    assert.deepEqual(rorQueries('uni" OR (x:*)'), { exact: "uni or x", prefix: "uni* or* x*" });
  });

  it("waits for at least two characters", () => {
    assert.equal(rorQueries("m"), null);
    assert.equal(rorQueries("  "), null);
  });

  it("limits every search to Australia and the type's organisations", () => {
    const url = new URL(rorSearchUrl("mona*", rorTypesFor("university")));
    assert.equal(url.origin + url.pathname, "https://api.ror.org/v2/organizations");
    assert.equal(url.searchParams.get("query"), "mona*");
    assert.equal(url.searchParams.get("filter"), "locations.geonames_details.country_code:AU,types:education");
    assert.ok(rorTypesFor("research_institute").includes("nonprofit"));
  });
});

describe("ROR records", () => {
  it("reads a v2 record", () => {
    const m = toRorInstitution(monash);
    assert.ok(m);
    assert.equal(m.id, "02bfwt286");
    assert.equal(m.name, "Monash University");
    assert.equal(m.acronym, "MU");
    assert.deepEqual(m.otherNames, ["MU"]);
    assert.equal(m.website, "https://www.monash.edu");
    assert.deepEqual(m.domains, ["monash.edu"]);
    assert.equal(m.countryCode, "AU");
    assert.equal(institutionDetail(m), "Clayton, Victoria · monash.edu");
    assert.equal(isEligible(m), true);
  });

  it("skips records without an id or a name", () => {
    assert.equal(toRorInstitution(null), null);
    assert.equal(toRorInstitution({ ...monash, id: "nope" }), null);
    assert.equal(toRorInstitution({ ...monash, names: [] }), null);
  });

  it("takes active Australian institutions only", () => {
    const m = toRorInstitution(monash)!;
    assert.equal(isEligible({ ...m, countryCode: "NZ" }), false);
    assert.equal(isEligible({ ...m, status: "inactive" }), false);
  });
});

describe("ranking", () => {
  it("puts names that fit every typed word first", () => {
    const items = [inst("Melbourne Free University"), inst("RMIT University"), inst("The University of Melbourne")];
    assert.equal(rankInstitutions("univ of melb", items)[0].name, "The University of Melbourne");
  });

  it("matches aliases and acronyms too", () => {
    const items = [inst("TAFE NSW"), inst("UNSW Sydney", ["UNSW", "University of New South Wales"])];
    assert.equal(rankInstitutions("unsw", items)[0].name, "UNSW Sydney");
    assert.equal(rankInstitutions("university of new south", items)[0].name, "UNSW Sydney");
  });

  it("leaves out names that don't fit when some do", () => {
    const items = [inst("Royal College of Radiologists"), inst("Monash University")];
    assert.deepEqual(rankInstitutions("mona", items).map((i) => i.name), ["Monash University"]);
  });

  it("keeps ROR's order when nothing fits better", () => {
    const items = [inst("Alpha College"), inst("Beta College")];
    assert.deepEqual(rankInstitutions("zzz", items).map((i) => i.name), ["Alpha College", "Beta College"]);
  });
});

describe("domainFitsInstitution", () => {
  const inst = { domains: ["monash.edu"], website: "https://www.monash.edu" };
  it("takes the institution's own domain and its subdomains", () => {
    assert.equal(domainFitsInstitution("monash.edu", inst), true);
    assert.equal(domainFitsInstitution("student.monash.edu", inst), true);
  });
  it("refuses another institution's domain", () => {
    assert.equal(domainFitsInstitution("unimelb.edu.au", inst), false);
    assert.equal(domainFitsInstitution("notmonash.edu", inst), false);
  });
  it("uses the website when ROR lists no domains, and allows anything when it has neither", () => {
    assert.equal(domainFitsInstitution("monash.edu", { domains: [], website: "https://www.monash.edu/" }), true);
    assert.equal(domainFitsInstitution("other.edu.au", { domains: [], website: "https://www.monash.edu/" }), false);
    assert.equal(domainFitsInstitution("other.edu.au", { domains: [], website: null }), true);
  });
});