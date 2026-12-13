import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addMonths,
  canChangeRole,
  canReviewArticle,
  claimableDomain,
  classifyStudentEmail,
  coveredByVerified,
  dnsRecordsMatch,
  dnsRecordValue,
  domainsAbove,
  emailProvesDomain,
  institutionOpen,
  institutionReadable,
  isSsoConnection,
  isStudyLevel,
  matchDomain,
  monthKey,
  monthStart,
  myhitchReviewFor,
  needsInstitutionReview,
  parseEmailList,
  quotaState,
  roleCan,
  slugify,
} from "./institutionRules";

describe("roles", () => {
  it("gives the console only to owners, admins and editors", () => {
    assert.equal(roleCan("owner", "view_console"), true);
    assert.equal(roleCan("admin", "view_console"), true);
    assert.equal(roleCan("editor", "view_console"), true);
    assert.equal(roleCan("staff", "view_console"), false);
    assert.equal(roleCan("student", "view_console"), false);
  });

  it("keeps the plan with owners", () => {
    assert.equal(roleCan("owner", "manage_plan"), true);
    assert.equal(roleCan("admin", "manage_plan"), false);
  });

  it("lets admins manage staff but not admins or owners", () => {
    const admin = { userId: "a", role: "admin" as const };
    assert.equal(canChangeRole(admin, { userId: "s", role: "staff" }, "editor"), true);
    assert.equal(canChangeRole(admin, { userId: "s", role: "student" }, null), true);
    assert.equal(canChangeRole(admin, { userId: "s", role: "staff" }, "admin"), false);
    assert.equal(canChangeRole(admin, { userId: "b", role: "admin" }, "staff"), false);
    assert.equal(canChangeRole(admin, { userId: "o", role: "owner" }, null), false);
  });

  it("lets owners manage admins but never themselves", () => {
    const owner = { userId: "o", role: "owner" as const };
    assert.equal(canChangeRole(owner, { userId: "a", role: "admin" }, "staff"), true);
    assert.equal(canChangeRole(owner, { userId: "s", role: "staff" }, "owner"), true);
    assert.equal(canChangeRole(owner, owner, "staff"), false);
    assert.equal(canChangeRole(owner, owner, null), false);
  });

  it("never lets editors or members change roles", () => {
    assert.equal(canChangeRole({ userId: "e", role: "editor" }, { userId: "s", role: "student" }, "staff"), false);
    assert.equal(canChangeRole({ userId: "s", role: "staff" }, { userId: "t", role: "student" }, null), false);
  });
});

describe("institution review", () => {
  const rules = { studentsNeedApproval: true, staffNeedApproval: false };
  it("follows the student and staff rules", () => {
    assert.equal(needsInstitutionReview("student", rules), true);
    assert.equal(needsInstitutionReview("staff", rules), false);
    assert.equal(needsInstitutionReview("staff", { ...rules, staffNeedApproval: true }), true);
    assert.equal(needsInstitutionReview("student", { ...rules, studentsNeedApproval: false }), false);
    assert.equal(needsInstitutionReview("editor", { studentsNeedApproval: true, staffNeedApproval: true }), false);
    assert.equal(needsInstitutionReview("owner", { studentsNeedApproval: true, staffNeedApproval: true }), false);
  });

  it("limits editors to their department and stops self-review", () => {
    const article = { authorId: "w", departmentId: "d1" };
    assert.equal(canReviewArticle({ userId: "e", role: "editor", departmentId: "d1" }, article), true);
    assert.equal(canReviewArticle({ userId: "e", role: "editor", departmentId: "d2" }, article), false);
    assert.equal(canReviewArticle({ userId: "e", role: "editor", departmentId: null }, article), true);
    assert.equal(canReviewArticle({ userId: "a", role: "admin", departmentId: "d2" }, article), true);
    assert.equal(canReviewArticle({ userId: "w", role: "owner", departmentId: null }, article), false);
    assert.equal(canReviewArticle({ userId: "s", role: "staff", departmentId: "d1" }, article), false);
  });
});

describe("domains", () => {
  it("refuses free mail and shared suffixes", () => {
    assert.equal(claimableDomain("@UNI.edu.au"), "uni.edu.au");
    assert.equal(claimableDomain("gmail.com"), null);
    assert.equal(claimableDomain("edu.au"), null);
    assert.equal(claimableDomain("ac.uk"), null);
    assert.equal(claimableDomain("co.nz"), null);
    assert.equal(claimableDomain("ox.ac.uk"), "ox.ac.uk");
    assert.equal(claimableDomain("not a domain"), null);
  });

  it("proves a domain only by an address exactly on it", () => {
    assert.equal(emailProvesDomain("a@uni.edu.au", "uni.edu.au"), true);
    assert.equal(emailProvesDomain("a@staff.uni.edu.au", "uni.edu.au"), false);
    assert.equal(emailProvesDomain("a@uni.edu.au", "edu.au"), false);
    assert.equal(emailProvesDomain("a@uni.edu.au", "staff.uni.edu.au"), false);
  });

  it("covers subdomains of a verified domain", () => {
    assert.equal(coveredByVerified("student.uni.edu.au", ["uni.edu.au"]), true);
    assert.equal(coveredByVerified("uni.edu.au", ["uni.edu.au"]), false);
    assert.equal(coveredByVerified("other.edu.au", ["uni.edu.au"]), false);
  });

  it("matches the most specific domain", () => {
    const domains = [{ domain: "uni.edu.au", id: 1 }, { domain: "student.uni.edu.au", id: 2 }];
    assert.equal(matchDomain("x@student.uni.edu.au", domains)?.id, 2);
    assert.equal(matchDomain("x@lab.student.uni.edu.au", domains)?.id, 2);
    assert.equal(matchDomain("x@staff.uni.edu.au", domains)?.id, 1);
    assert.equal(matchDomain("x@uni.edu.au", domains)?.id, 1);
    assert.equal(matchDomain("x@notuni.edu.au", domains), null);
    assert.equal(matchDomain("not-an-email", domains), null);
  });

  it("lists every domain above an address", () => {
    assert.deepEqual(domainsAbove("a@staff.uni.edu.au"), ["staff.uni.edu.au", "uni.edu.au", "edu.au"]);
    assert.deepEqual(domainsAbove("bad"), []);
  });

  it("reads DNS TXT records, joined across chunks", () => {
    assert.equal(dnsRecordValue("abc"), "myhitch-lens-verification=abc");
    assert.equal(dnsRecordsMatch([["v=spf1 -all"], ["myhitch-lens-", "verification=abc"]], "abc"), true);
    assert.equal(dnsRecordsMatch([["myhitch-lens-verification=abd"]], "abc"), false);
    assert.equal(dnsRecordsMatch([], "abc"), false);
  });
});

describe("plans and quotas", () => {
  it("alerts at 80% and stops at the limit", () => {
    assert.deepEqual(quotaState(15, 20), { used: 15, limit: 20, percent: 75, near: false, full: false });
    assert.equal(quotaState(16, 20).near, true);
    assert.equal(quotaState(16, 20).full, false);
    assert.equal(quotaState(20, 20).full, true);
    assert.equal(quotaState(999, null).full, false);
    assert.equal(quotaState(999, null).percent, null);
  });

  it("counts months in UTC", () => {
    const at = new Date("2026-12-31T23:30:00Z");
    assert.equal(monthKey(at), "2026-12");
    assert.equal(monthStart(at).toISOString(), "2026-12-01T00:00:00.000Z");
    assert.equal(addMonths(new Date("2026-12-13T00:00:00Z"), 3).toISOString(), "2027-03-13T00:00:00.000Z");
  });
});

describe("trust levels", () => {
  it("fully reviews new institutions and audits partners", () => {
    for (const n of [1, 2, 3, 7]) assert.equal(myhitchReviewFor("new", n), "full");
    for (const n of [1, 2, 3]) assert.equal(myhitchReviewFor("partner", n), "audit");
  });

  it("spot checks one in five for trusted institutions", () => {
    const seq = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => myhitchReviewFor("trusted", n));
    assert.deepEqual(seq, ["full", "skipped", "skipped", "skipped", "skipped", "full", "skipped", "skipped", "skipped", "skipped", "full"]);
  });
});

describe("status", () => {
  it("stops joining and publishing unless active", () => {
    assert.equal(institutionOpen("active"), true);
    assert.equal(institutionOpen("suspended"), false);
    assert.equal(institutionOpen("pending_owner"), false);
    assert.equal(institutionReadable("suspended"), true);
    assert.equal(institutionReadable("revoked"), false);
  });

  it("makes slugs", () => {
    assert.equal(slugify("Université de Montréal"), "universite-de-montreal");
    assert.equal(slugify("  Southern Coast University!! "), "southern-coast-university");
    assert.equal(slugify("***"), "institution");
  });
});

describe("single sign-on", () => {
  it("accepts Auth0 connection names only", () => {
    assert.equal(isSsoConnection("unimelb-saml"), true);
    assert.equal(isSsoConnection("Uni_AAD2"), true);
    assert.equal(isSsoConnection("a"), false);
    assert.equal(isSsoConnection("-lead"), false);
    assert.equal(isSsoConnection("bad name"), false);
    assert.equal(isSsoConnection("x&evil=1"), false);
    assert.equal(isSsoConnection(null), false);
    assert.equal(isSsoConnection("a".repeat(129)), false);
  });
});

describe("student sign-in", () => {
  const inst = (name: string, slug: string, status = "active", ssoConnection: string | null = null) => ({ name, slug, status, ssoConnection });
  const domains = [
    { domain: "zz.edu.au", studentDomain: false, institution: inst("ZZ University", "zz") },
    { domain: "student.zz.edu.au", studentDomain: true, institution: inst("ZZ University", "zz", "active", "zz-saml") },
    { domain: "paused.edu.au", studentDomain: true, institution: inst("Paused Uni", "paused", "suspended") },
    { domain: "gone.edu.au", studentDomain: true, institution: inst("Gone Uni", "gone", "revoked") },
    { domain: "bad.edu.au", studentDomain: true, institution: inst("Bad Uni", "bad", "active", "has spaces") },
  ];

  it("finds the university of a student email, with its single sign-on", () => {
    assert.deepEqual(classifyStudentEmail("Zara@Student.ZZ.edu.au", domains), { kind: "student", name: "ZZ University", slug: "zz", connection: "zz-saml" });
    assert.deepEqual(classifyStudentEmail("a@lab.student.zz.edu.au", domains), { kind: "student", name: "ZZ University", slug: "zz", connection: "zz-saml" });
  });

  it("tells staff, paused, unknown, personal and broken emails apart", () => {
    assert.deepEqual(classifyStudentEmail("lecturer@zz.edu.au", domains), { kind: "staff", name: "ZZ University" });
    assert.deepEqual(classifyStudentEmail("s@paused.edu.au", domains), { kind: "paused", name: "Paused Uni" });
    assert.deepEqual(classifyStudentEmail("s@gone.edu.au", domains), { kind: "none" });
    assert.deepEqual(classifyStudentEmail("s@other.edu.au", domains), { kind: "none" });
    assert.deepEqual(classifyStudentEmail("zara@gmail.com", domains), { kind: "personal" });
    assert.deepEqual(classifyStudentEmail("not an email", domains), { kind: "invalid" });
  });

  it("drops a malformed single sign-on connection", () => {
    assert.deepEqual(classifyStudentEmail("s@bad.edu.au", domains), { kind: "student", name: "Bad Uni", slug: "bad", connection: null });
  });

  it("reads pasted and CSV email lists", () => {
    const csv = 'name,email\n"Kim C","Kim@Student.zz.edu.au"\nJo, jo@gmail.com; kim@student.zz.edu.au\n<sam@zz.edu.au>\tnot@valid\nplain text';
    const r = parseEmailList(csv);
    assert.deepEqual(r.emails, ["kim@student.zz.edu.au", "jo@gmail.com", "sam@zz.edu.au"]);
    assert.deepEqual(r.invalid, ["not@valid"]);
    assert.equal(r.extra, 0);
    const many = Array.from({ length: 5 }, (_, i) => `s${i}@zz.edu.au`).join("\n");
    assert.deepEqual(parseEmailList(many, 3), { emails: ["s0@zz.edu.au", "s1@zz.edu.au", "s2@zz.edu.au"], invalid: [], extra: 2 });
  });

  it("knows the levels of study", () => {
    assert.equal(isStudyLevel("Honours"), true);
    assert.equal(isStudyLevel("honours"), false);
    assert.equal(isStudyLevel(3), false);
  });
});
