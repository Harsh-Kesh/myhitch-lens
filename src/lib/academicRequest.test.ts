import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emailDomainOf,
  isUnderDomain,
  normalizeDomain,
  normalizeWebsite,
  parseAcademicRequest,
} from "./academicRequest";

const valid = {
  rorId: "02bfwt286",
  institutionName: "Southern Coast University",
  institutionType: "university",
  website: "www.scu.edu.au",
  emailDomain: "@SCU.edu.au",
  country: "Australia",
  department: "",
  contactName: "Jane Smith",
  contactRole: "Head of Research Office",
  contactEmail: "Jane.Smith@research.scu.edu.au",
  contactPhone: "+61 2 9000 0000",
  academicStaff: "1,200",
  students: "",
  uses: ["faculty_research", "faculty_research", "not_a_use"],
  message: "",
  consent: true,
};

describe("Lens Academic request", () => {
  it("accepts a complete request and tidies it", () => {
    const r = parseAcademicRequest(valid);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.value.emailDomain, "scu.edu.au");
    assert.equal(r.value.website, "https://www.scu.edu.au");
    assert.equal(r.value.contactEmail, "jane.smith@research.scu.edu.au");
    assert.equal(r.value.academicStaff, 1200);
    assert.equal(r.value.students, null);
    assert.equal(r.value.department, null);
    assert.deepEqual(r.value.uses, ["faculty_research"]);
  });

  it("reports every missing field at once", () => {
    const r = parseAcademicRequest({});
    assert.equal(r.ok, false);
    if (r.ok) return;
    for (const k of ["institutionName", "institutionType", "website", "emailDomain", "country", "contactName", "contactRole", "contactEmail", "uses", "consent"]) {
      assert.ok(k in r.errors, `${k} should be reported`);
    }
  });

  it("refuses a free mail domain", () => {
    const r = parseAcademicRequest({ ...valid, emailDomain: "gmail.com", contactEmail: "jane@gmail.com" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.errors.emailDomain ?? "", /own email domain/);
  });

  it("needs the contact email on the institution's domain", () => {
    const r = parseAcademicRequest({ ...valid, contactEmail: "jane@othercollege.edu" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.errors.contactEmail ?? "", /scu\.edu\.au/);
  });

  it("does not take a look-alike domain as a subdomain", () => {
    const r = parseAcademicRequest({ ...valid, contactEmail: "jane@fakescu.edu.au" });
    assert.equal(r.ok, false);
  });

  it("needs the institution chosen from the ROR list", () => {
    const r = parseAcademicRequest({ ...valid, rorId: "" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.errors.institutionName ?? "", /from the list/);
    assert.equal(parseAcademicRequest({ ...valid, rorId: "not-an-id" }).ok, false);
  });

  it("is open to Australia only", () => {
    const r = parseAcademicRequest({ ...valid, country: "New Zealand" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.errors.country ?? "", /Australian/);
    const ok = parseAcademicRequest({ ...valid, country: " australia " });
    assert.equal(ok.ok && ok.value.country, "Australia");
  });

  it("refuses bad numbers and a missing consent", () => {
    const r = parseAcademicRequest({ ...valid, students: "lots", consent: false });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.ok(r.errors.students);
    assert.ok(r.errors.consent);
  });
});

describe("domain helpers", () => {
  it("normalises domains", () => {
    assert.equal(normalizeDomain(" @Uni.Edu.AU. "), "uni.edu.au");
    assert.equal(normalizeDomain("not a domain"), null);
    assert.equal(normalizeDomain("localhost"), null);
  });

  it("reads an email's domain", () => {
    assert.equal(emailDomainOf("a@Staff.Uni.edu"), "staff.uni.edu");
    assert.equal(emailDomainOf("no-at-sign"), null);
  });

  it("matches subdomains only on a dot boundary", () => {
    assert.equal(isUnderDomain("staff.uni.edu.au", "uni.edu.au"), true);
    assert.equal(isUnderDomain("uni.edu.au", "uni.edu.au"), true);
    assert.equal(isUnderDomain("fakeuni.edu.au", "uni.edu.au"), false);
  });

  it("normalises websites", () => {
    assert.equal(normalizeWebsite("uni.edu.au/research"), "https://uni.edu.au/research");
    assert.equal(normalizeWebsite("ftp://uni.edu.au"), null);
    assert.equal(normalizeWebsite("javascript:alert(1)"), null);
    assert.equal(normalizeWebsite(""), null);
  });
});
