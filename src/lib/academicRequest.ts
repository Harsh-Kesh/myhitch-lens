/**
 * Lens Academic: the request a university sends from /academic/request, checked the same way in the browser and on the
 * server. Client-safe: no database here (see lib/academic.ts for that).
 */

export const INSTITUTION_TYPES = [
  { value: "university", label: "University" },
  { value: "college", label: "College / Polytechnic" },
  { value: "research_institute", label: "Research institute" },
  { value: "other", label: "Other academic body" },
] as const;

export const ACADEMIC_USES = [
  { value: "faculty_research", label: "Publish faculty research" },
  { value: "student_research", label: "Showcase student research and theses" },
  { value: "conference_papers", label: "Conference and working papers" },
  { value: "industry_partnerships", label: "Find industry partners and sponsors" },
  { value: "teaching", label: "Teaching and course reading lists" },
] as const;

export type InstitutionType = (typeof INSTITUTION_TYPES)[number]["value"];
export type AcademicUse = (typeof ACADEMIC_USES)[number]["value"];

/** Free mailbox providers: an institution has to request with its own domain, since approval opens it to that domain. */
const PUBLIC_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "qq.com",
  "163.com",
]);

const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL = /^[^\s@]{1,64}@([^\s@]{4,253})$/;
const MAX_HEADCOUNT = 10_000_000;

/** Lens Academic is open to Australian institutions only for now (the ROR list is limited the same way, lib/ror.ts). */
export const ACADEMIC_COUNTRY_NAME = "Australia";

/** A ROR id ("02bfwt286"), as lib/ror.ts normalizeRorId gives it. */
const ROR_ID = /^0[a-z0-9]{6}[0-9]{2}$/;

export interface AcademicRequestInput {
  /** The institution's ROR id: it was picked from the ROR list, so its name matches the registry. */
  rorId: string;
  institutionName: string;
  institutionType: InstitutionType;
  website: string;
  emailDomain: string;
  country: string;
  department: string | null;
  contactName: string;
  contactRole: string;
  contactEmail: string;
  contactPhone: string | null;
  academicStaff: number | null;
  students: number | null;
  uses: AcademicUse[];
  message: string | null;
}

export type FieldErrors = Partial<Record<keyof AcademicRequestInput | "consent", string>>;
export type ParsedRequest = { ok: true; value: AcademicRequestInput } | { ok: false; errors: FieldErrors };

/** "@Uni.Edu.au " -> "uni.edu.au"; null when it is not a domain. */
export function normalizeDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
  return HOSTNAME.test(d) ? d : null;
}

export function isPublicMailDomain(domain: string): boolean {
  return PUBLIC_MAIL_DOMAINS.has(domain);
}

/** The email's domain, lowercase, or null when it is not an email. */
export function emailDomainOf(email: string): string | null {
  const m = EMAIL.exec(email.trim().toLowerCase());
  return m ? normalizeDomain(m[1]) : null;
}

/** True when `domain` is `parent` or one of its subdomains (staff.uni.edu.au is under uni.edu.au). */
export function isUnderDomain(domain: string, parent: string): boolean {
  return domain === parent || domain.endsWith(`.${parent}`);
}

/** "uni.edu.au" -> https://uni.edu.au; adds https:// when missing. null when it is not a web address. */
export function normalizeWebsite(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!HOSTNAME.test(url.hostname.toLowerCase())) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function text(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function headcount(v: unknown): number | null | "bad" {
  const t = String(v ?? "").replace(/[,\s]/g, "");
  if (!t) return null;
  if (!/^\d+$/.test(t)) return "bad";
  const n = Number(t);
  return n > MAX_HEADCOUNT ? "bad" : n;
}

/**
 * Checks a request. `raw` holds the form's fields as strings (uses as a list, consent as a boolean). Every problem is
 * returned at once, keyed by field, so the form can show each next to its input.
 */
export function parseAcademicRequest(raw: Record<string, unknown>): ParsedRequest {
  const errors: FieldErrors = {};

  const institutionName = text(raw.institutionName, 150);
  const rorId = String(raw.rorId ?? "").trim().toLowerCase();
  if (institutionName.length < 2) errors.institutionName = "Search for your institution and choose it from the list.";
  else if (!ROR_ID.test(rorId)) errors.institutionName = "Choose your institution from the list, so its name matches exactly.";

  const typeValues: string[] = INSTITUTION_TYPES.map((t) => t.value);
  const institutionType = String(raw.institutionType ?? "");
  if (!typeValues.includes(institutionType)) errors.institutionType = "Choose the type of institution.";

  const website = normalizeWebsite(String(raw.website ?? ""));
  if (!website) errors.website = "Enter the institution's website, e.g. https://www.uni.edu.au";

  const emailDomain = normalizeDomain(String(raw.emailDomain ?? ""));
  if (!emailDomain) errors.emailDomain = "Enter the domain staff emails use, e.g. uni.edu.au";
  else if (isPublicMailDomain(emailDomain)) errors.emailDomain = "Use the institution's own email domain, not a free mail provider.";

  const country = text(raw.country, 60);
  if (country.toLowerCase() !== ACADEMIC_COUNTRY_NAME.toLowerCase())
    errors.country = "Lens Academic is open to Australian universities and academic institutions only, for now.";

  const department = text(raw.department, 150) || null;

  const contactName = text(raw.contactName, 120);
  if (contactName.length < 2) errors.contactName = "Enter your full name.";

  const contactRole = text(raw.contactRole, 120);
  if (contactRole.length < 2) errors.contactRole = "Enter your role, e.g. Head of Research Office.";

  const contactEmail = String(raw.contactEmail ?? "").trim().toLowerCase().slice(0, 254);
  const contactDomain = emailDomainOf(contactEmail);
  if (!contactDomain) errors.contactEmail = "Enter a valid email address.";
  else if (emailDomain && !isUnderDomain(contactDomain, emailDomain))
    errors.contactEmail = `Use your ${emailDomain} email so we can confirm you work there.`;

  const contactPhone = text(raw.contactPhone, 40) || null;
  if (contactPhone && !/^[+()\d\s.-]{6,40}$/.test(contactPhone)) errors.contactPhone = "Enter a valid phone number, or leave it blank.";

  const academicStaff = headcount(raw.academicStaff);
  if (academicStaff === "bad") errors.academicStaff = "Enter a whole number, or leave it blank.";
  const students = headcount(raw.students);
  if (students === "bad") errors.students = "Enter a whole number, or leave it blank.";

  const useValues: string[] = ACADEMIC_USES.map((u) => u.value);
  const rawUses = Array.isArray(raw.uses) ? raw.uses.map(String) : [];
  const uses = [...new Set(rawUses.filter((u) => useValues.includes(u)))] as AcademicUse[];
  if (uses.length === 0) errors.uses = "Choose at least one way you plan to use Lens Academic.";

  const message = String(raw.message ?? "").trim().slice(0, 2000) || null;

  if (raw.consent !== true) errors.consent = "Confirm you are authorised to request access for this institution.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      rorId,
      institutionName,
      institutionType: institutionType as InstitutionType,
      website: website!,
      emailDomain: emailDomain!,
      country: ACADEMIC_COUNTRY_NAME,
      department,
      contactName,
      contactRole,
      contactEmail,
      contactPhone,
      academicStaff: academicStaff as number | null,
      students: students as number | null,
      uses,
      message,
    },
  };
}
