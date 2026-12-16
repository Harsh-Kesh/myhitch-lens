/**
 * ROR, the Research Organization Registry (ror.org): the list of real research organisations a Lens Academic request
 * picks its institution from, so the name matches the registry exactly. Its data is CC0. API v2:
 * https://ror.readme.io/docs/rest-api. Lens Academic is open to Australian institutions only, so every search and
 * check is limited to Australia.
 *
 * Client-safe: no network here (see lib/rorApi.ts for the calls).
 */

import type { InstitutionType } from "@/lib/academicRequest";

export const ROR_API = "https://api.ror.org/v2/organizations";

/** The one country Lens Academic is open to for now. */
export const ACADEMIC_COUNTRY = { code: "AU", name: "Australia" } as const;

/** An institution as the request form shows and stores it. */
export interface RorInstitution {
  /** The ROR id without the https://ror.org/ prefix, e.g. "02bfwt286". */
  id: string;
  /** ROR's display name, e.g. "Monash University". */
  name: string;
  /** Other names (labels, aliases, acronyms), used to match what people type. */
  otherNames: string[];
  acronym: string | null;
  city: string | null;
  state: string | null;
  countryCode: string | null;
  website: string | null;
  domains: string[];
  types: string[];
  status: string;
}

/** A ROR id: "0" + six base-32 characters + two check digits. */
const ROR_ID = /^0[a-z0-9]{6}[0-9]{2}$/;

/** "https://ror.org/02bfwt286", "ror.org/02bfwt286" or "02bfwt286" -> "02bfwt286"; null when it is not a ROR id. */
export function normalizeRorId(raw: string): string | null {
  const id = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^ror\.org\//, "");
  return ROR_ID.test(id) ? id : null;
}

export function rorUrl(id: string): string {
  return `https://ror.org/${id}`;
}

/**
 * The ROR organisation types searched for each institution type on the form. Universities and colleges are
 * "education"; research institutes are often listed as facilities or non-profits (WEHI, Garvan), so those are added.
 */
export function rorTypesFor(type: InstitutionType | string): string[] {
  switch (type) {
    case "university":
    case "college":
      return ["education"];
    case "research_institute":
      return ["education", "facility", "nonprofit", "government"];
    default:
      return ["education", "facility", "nonprofit", "government", "healthcare", "archive"];
  }
}

/** Characters ROR's query syntax treats as operators; they are dropped from what people type. */
const QUERY_SYNTAX = /[+\-=&|><!(){}[\]^"~*?:\\/]/g;

/** What was typed, as lowercase words with ROR's operators removed. At most 8 words. */
export function queryWords(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(QUERY_SYNTAX, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * The two searches sent to ROR for what was typed: the words as they are (best ranking for whole words and acronyms)
 * and the same words as prefixes, so a half-typed "mona" finds Monash. null when there is too little to search.
 */
export function rorQueries(text: string): { exact: string; prefix: string } | null {
  const words = queryWords(text);
  if (words.join("").length < 2) return null;
  return { exact: words.join(" "), prefix: words.map((w) => `${w}*`).join(" ") };
}

/** The search URL for one query, limited to Australia and the given types. */
export function rorSearchUrl(query: string, types: string[]): string {
  const filter = [`locations.geonames_details.country_code:${ACADEMIC_COUNTRY.code}`, ...types.map((t) => `types:${t}`)].join(",");
  return `${ROR_API}?query=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}`;
}

type RorName = { value?: unknown; types?: unknown };
type RorRecord = {
  id?: unknown;
  names?: unknown;
  locations?: unknown;
  links?: unknown;
  domains?: unknown;
  types?: unknown;
  status?: unknown;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((s): s is string => s !== null) : []);

/** One ROR v2 record as a RorInstitution; null when it has no id or display name. */
export function toRorInstitution(raw: unknown): RorInstitution | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RorRecord;
  const id = normalizeRorId(String(r.id ?? ""));
  const names = (Array.isArray(r.names) ? r.names : []) as RorName[];
  const nameTypes = (n: RorName) => strings(n.types);
  const display = names.find((n) => nameTypes(n).includes("ror_display")) ?? names.find((n) => nameTypes(n).includes("label"));
  const name = str(display?.value);
  if (!id || !name) return null;

  const otherNames = [...new Set(names.map((n) => str(n.value)).filter((v): v is string => v !== null && v !== name))];
  const acronym = str(names.find((n) => nameTypes(n).includes("acronym"))?.value);
  const location = (Array.isArray(r.locations) ? r.locations[0] : null) as { geonames_details?: Record<string, unknown> } | null;
  const geo = location?.geonames_details ?? {};
  const links = (Array.isArray(r.links) ? r.links : []) as { type?: unknown; value?: unknown }[];

  return {
    id,
    name,
    otherNames,
    acronym,
    city: str(geo.name),
    state: str(geo.country_subdivision_name),
    countryCode: str(geo.country_code)?.toUpperCase() ?? null,
    website: str(links.find((l) => l.type === "website")?.value),
    domains: strings(r.domains).map((d) => d.toLowerCase()),
    types: strings(r.types),
    status: str(r.status) ?? "active",
  };
}

/**
 * Whether an email domain belongs to the institution as ROR records it: the domain is one of ROR's domains or its
 * website's host, or a subdomain of one (staff.uni.edu.au fits uni.edu.au). Also true the other way round
 * (ROR lists "it.uni.edu.au", the request says uni.edu.au), and when ROR records neither domains nor a website,
 * so there is nothing to compare (NexBoard's reviewer still checks the request).
 */
export function domainFitsInstitution(emailDomain: string, inst: Pick<RorInstitution, "domains" | "website">): boolean {
  const known = new Set(inst.domains.map((d) => d.toLowerCase().replace(/^www\./, "")));
  if (inst.website) {
    try {
      known.add(new URL(inst.website).hostname.toLowerCase().replace(/^www\./, ""));
    } catch {
      // a website ROR stores in an unexpected shape: ignore it
    }
  }
  if (known.size === 0) return true;
  const d = emailDomain.toLowerCase();
  for (const k of known) {
    if (d === k || d.endsWith(`.${k}`) || k.endsWith(`.${d}`)) return true;
  }
  return false;
}

/** True for an active Australian institution: the only kind Lens Academic takes for now. */
export function isEligible(inst: RorInstitution): boolean {
  return inst.status === "active" && inst.countryCode === ACADEMIC_COUNTRY.code;
}

/**
 * How well a name fits what was typed: every typed word should begin a word of the name. 0 when one doesn't. A name
 * that starts with what was typed, or equals it, scores higher.
 */
function nameScore(words: string[], name: string): number {
  const nameWords = coreWords(name);
  if (words.length === nameWords.length && words.every((w, i) => nameWords[i] === w)) return 100;
  let score = 0;
  for (const w of words) {
    if (nameWords.includes(w)) score += 3;
    else if (nameWords.some((n) => n.startsWith(w))) score += 2;
    else return 0;
  }
  // The typed words in the name's own order ("univ melb" in "University of Melbourne"), best at its start.
  for (let i = 0; i + words.length <= nameWords.length; i++) {
    if (words.every((w, k) => nameWords[i + k].startsWith(w))) {
      score += i === 0 ? 9 : 4;
      break;
    }
  }
  return score;
}

const MINOR_WORDS = new Set(["of", "the", "and", "for"]);

/** A name's words without "of", "the", "and", "for", which people often leave out when they type. */
function coreWords(text: string): string[] {
  return queryWords(text).filter((w) => !MINOR_WORDS.has(w));
}

/** Orders search results by how well their names fit what was typed; ROR's order breaks ties. */
export function rankInstitutions(text: string, items: RorInstitution[]): RorInstitution[] {
  const words = coreWords(text);
  if (words.length === 0) return items;
  const scored = items.map((inst, i) => ({
    inst,
    i,
    score: Math.max(nameScore(words, inst.name), ...inst.otherNames.map((n) => nameScore(words, n)), 0),
  }));
  // When some names fit, the ones that don't (ROR also matches on other fields) only crowd the list.
  const fitting = scored.some((s) => s.score > 0) ? scored.filter((s) => s.score > 0) : scored;
  return fitting.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.inst);
}

/** "Clayton, Victoria · monash.edu": the line under a name in the list. */
export function institutionDetail(inst: RorInstitution): string {
  const place = [inst.city, inst.state].filter(Boolean).join(", ");
  return [place, inst.domains[0] ?? null].filter(Boolean).join(" · ");
}
