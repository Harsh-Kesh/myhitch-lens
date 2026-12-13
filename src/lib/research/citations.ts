/**
 * Research Studio references: the reference record, six citation styles (in-text citations and the reference list),
 * and importers for BibTeX, RIS, CSL-JSON (Zotero, Mendeley), Crossref and OpenAlex records. Client-safe and pure.
 */

export const REF_TYPES = ["article", "book", "chapter", "conference", "thesis", "report", "web"] as const;
export type RefType = (typeof REF_TYPES)[number];

export const REF_TYPE_LABELS: Record<RefType, string> = {
  article: "Journal article",
  book: "Book",
  chapter: "Book chapter",
  conference: "Conference paper",
  thesis: "Thesis",
  report: "Report",
  web: "Web page",
};

/** A person, or an organisation as the author (`literal`). */
export interface Person {
  family?: string;
  given?: string;
  literal?: string;
}

export interface RefData {
  type: RefType;
  authors: Person[];
  editors?: Person[];
  title: string;
  /** Journal, book (for a chapter), proceedings, website. */
  container?: string;
  year?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  edition?: string;
  publisher?: string;
  place?: string;
  doi?: string;
  url?: string;
  isbn?: string;
  /** For a thesis: "PhD thesis", "Master's thesis". */
  genre?: string;
  /** YYYY-MM-DD the web page was read. */
  accessed?: string;
}

export interface StoredReference {
  key: string;
  data: RefData;
}

export const CITATION_STYLES = ["apa", "harvard", "mla", "ieee", "chicago", "vancouver"] as const;
export type CitationStyle = (typeof CITATION_STYLES)[number];

export const STYLE_LABELS: Record<CitationStyle, string> = {
  apa: "APA 7th",
  harvard: "Harvard",
  mla: "MLA 9th",
  ieee: "IEEE",
  chicago: "Chicago (author-date)",
  vancouver: "Vancouver",
};

export function isCitationStyle(v: unknown): v is CitationStyle {
  return typeof v === "string" && (CITATION_STYLES as readonly string[]).includes(v);
}

export function isNumericStyle(style: CitationStyle): boolean {
  return style === "ieee" || style === "vancouver";
}

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

const clean = (v: unknown, max = 600): string | undefined => {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const t = String(v).replace(/\s+/g, " ").trim().slice(0, max);
  return t || undefined;
};

/** A DOI without its resolver prefix ("10.1000/xyz"), or undefined when it doesn't look like one. */
export function normalizeDoi(raw: unknown): string | undefined {
  const t = clean(raw, 300);
  if (!t) return undefined;
  const m = t.replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").match(/^10\.\d{4,9}\/\S+$/);
  return m ? m[0].replace(/[.,;]+$/, "") : undefined;
}

function cleanPerson(p: unknown): Person | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  const literal = clean(o.literal, 200);
  if (literal) return { literal };
  const family = clean(o.family, 120);
  const given = clean(o.given, 120);
  if (!family && !given) return null;
  return family ? { family, ...(given ? { given } : {}) } : { literal: given };
}

/** Make any stored or imported value a safe RefData (unknown keys dropped, lengths capped). */
export function sanitizeRef(raw: unknown): RefData | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const title = clean(o.title, 500);
  if (!title) return null;
  const type = (REF_TYPES as readonly string[]).includes(o.type as string) ? (o.type as RefType) : "article";
  const people = (v: unknown) => (Array.isArray(v) ? v.map(cleanPerson).filter((x): x is Person => x !== null).slice(0, 100) : []);
  const out: RefData = { type, authors: people(o.authors), title };
  const editors = people(o.editors);
  if (editors.length) out.editors = editors;
  for (const k of ["container", "volume", "issue", "pages", "edition", "publisher", "place", "isbn", "genre"] as const) {
    const v = clean(o[k], k === "container" ? 300 : 120);
    if (v) out[k] = v;
  }
  const year = clean(o.year, 20);
  if (year) out.year = (year.match(/\d{4}/) ?? [year])[0];
  const doi = normalizeDoi(o.doi);
  if (doi) out.doi = doi;
  const url = clean(o.url, 1000);
  if (url && /^https?:\/\//i.test(url)) out.url = url;
  const accessed = clean(o.accessed, 10);
  if (accessed && /^\d{4}-\d{2}-\d{2}$/.test(accessed)) out.accessed = accessed;
  return out;
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** "Family, Given" or "Given Family" (or an organisation in braces) into a Person. */
export function parseName(raw: string): Person {
  const t = raw.replace(/\s+/g, " ").trim();
  if (/^\{.*\}$/.test(t)) return { literal: t.slice(1, -1).trim() };
  if (t.includes(",")) {
    const [family, ...rest] = t.split(",");
    const given = rest.join(",").trim();
    return given ? { family: family.trim(), given } : { family: family.trim() };
  }
  const parts = t.split(" ");
  if (parts.length === 1) return { family: parts[0] };
  // keep particles ("van", "de", "von") with the family name
  let i = parts.length - 1;
  while (i > 1 && /^(van|von|de|der|den|da|di|del|la|le|du|dos|ten|ter)$/i.test(parts[i - 1])) i--;
  return { family: parts.slice(i).join(" "), given: parts.slice(0, i).join(" ") };
}

const initialsOf = (given: string | undefined, withDots: boolean, spaced: boolean): string => {
  if (!given) return "";
  const parts = given.split(/[\s]+/).filter(Boolean);
  return parts
    .map((p) =>
      p
        .split("-")
        .map((h) => (h[0] ? h[0].toUpperCase() + (withDots ? "." : "") : ""))
        .join("-"),
    )
    .join(spaced ? " " : "");
};

const familyOf = (p: Person): string => p.literal ?? p.family ?? p.given ?? "";

/** "Family, G. G." (APA, Harvard). */
const famInit = (p: Person) => (p.literal ? p.literal : p.given ? `${p.family}, ${initialsOf(p.given, true, true)}` : `${p.family}`);
/** "G. G. Family" (IEEE). */
const initFam = (p: Person) => (p.literal ? p.literal : p.given ? `${initialsOf(p.given, true, true)} ${p.family}` : `${p.family}`);
/** "Family GG" (Vancouver). */
const famInitTight = (p: Person) => (p.literal ? p.literal : p.given ? `${p.family} ${initialsOf(p.given, false, false)}` : `${p.family}`);
/** "Family, Given" (MLA, Chicago first author). */
const famGiven = (p: Person) => (p.literal ? p.literal : p.given ? `${p.family}, ${p.given}` : `${p.family}`);
/** "Given Family" (MLA, Chicago later authors). */
const givenFam = (p: Person) => (p.literal ? p.literal : p.given ? `${p.given} ${p.family}` : `${p.family}`);

function joinList(items: string[], and: string, serialComma: boolean): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} ${and} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}${serialComma ? "," : ""} ${and} ${items[items.length - 1]}`;
}

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const e = escapeHtml;
const it = (s: string | undefined) => (s ? `<i>${e(s)}</i>` : "");
const end = (s: string) => (/[.?!]$/.test(s.replace(/<[^>]+>/g, "")) ? s : `${s}.`);
const doiLink = (d: RefData) => (d.doi ? `https://doi.org/${e(d.doi)}` : d.url ? e(d.url) : "");
const pagesDash = (p: string | undefined) => (p ? p.replace(/\s*-+\s*/g, "–") : "");
const yearOr = (d: RefData, nd = "n.d.") => d.year ?? nd;

// ---------------------------------------------------------------------------
// Reference list entries
// ---------------------------------------------------------------------------

function apaAuthors(people: Person[]): string {
  const names = people.map(famInit);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length <= 20) return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
  return `${names.slice(0, 19).join(", ")}, . . . ${names[names.length - 1]}`;
}

function apa(d: RefData, suffix: string): string {
  const who = d.authors.length ? e(apaAuthors(d.authors)) : "";
  const date = `(${e(yearOr(d))}${suffix})`;
  const head = who ? `${end(who)} ${date}.` : "";
  const link = doiLink(d);
  const tail = link ? ` ${link}` : "";
  switch (d.type) {
    case "article": {
      const vol = d.volume ? `, <i>${e(d.volume)}</i>${d.issue ? `(${e(d.issue)})` : ""}` : "";
      const pp = d.pages ? `, ${e(pagesDash(d.pages))}` : "";
      const t = who ? `${head} ${end(e(d.title))}` : `${end(e(d.title))} ${date}.`;
      return `${t} ${it(d.container)}${vol}${pp}.${tail}`.replace(/\s+\./g, ".");
    }
    case "chapter": {
      const eds = d.editors?.length ? `${e(joinList(d.editors.map(initFam), "&", true))} (${d.editors.length > 1 ? "Eds." : "Ed."}), ` : "";
      const pp = d.pages ? ` (pp. ${e(pagesDash(d.pages))})` : "";
      return `${head} ${end(e(d.title))} In ${eds}${it(d.container)}${pp}.${d.publisher ? ` ${end(e(d.publisher))}` : ""}${tail}`;
    }
    case "conference": {
      const pp = d.pages ? ` (pp. ${e(pagesDash(d.pages))})` : "";
      return `${head} ${end(e(d.title))}${d.container ? ` In ${it(d.container)}${pp}.` : ""}${d.publisher ? ` ${end(e(d.publisher))}` : ""}${tail}`;
    }
    case "thesis":
      return `${head} ${it(d.title)} [${e(d.genre ?? "Thesis")}${d.publisher ? `, ${e(d.publisher)}` : ""}].${tail}`;
    case "web":
      return `${head} ${it(d.title)}.${d.container ? ` ${end(e(d.container))}` : ""}${tail}`;
    default: {
      const ed = d.edition ? ` (${e(d.edition)} ed.)` : "";
      return `${head} ${it(d.title)}${ed}.${d.publisher ? ` ${end(e(d.publisher))}` : ""}${tail}`;
    }
  }
}

function harvard(d: RefData, suffix: string): string {
  const names = d.authors.map(famInit);
  const who = names.length > 3 ? `${names[0]} et al.` : joinList(names, "and", false);
  const head = `${who ? `${e(who)} ` : ""}(${e(yearOr(d))}${suffix})`;
  const link = d.doi ? ` doi:${e(d.doi)}.` : d.url ? ` Available at: ${e(d.url)}${d.accessed ? ` (Accessed: ${e(d.accessed)})` : ""}.` : "";
  switch (d.type) {
    case "article": {
      const vol = d.volume ? `, ${e(d.volume)}${d.issue ? `(${e(d.issue)})` : ""}` : "";
      const pp = d.pages ? `, pp. ${e(pagesDash(d.pages))}` : "";
      return `${head} '${e(d.title)}', ${it(d.container)}${vol}${pp}.${link}`;
    }
    case "chapter": {
      const eds = d.editors?.length ? `${e(joinList(d.editors.map(famInit), "and", false))} (${d.editors.length > 1 ? "eds" : "ed."}) ` : "";
      const pp = d.pages ? `, pp. ${e(pagesDash(d.pages))}` : "";
      return `${head} '${e(d.title)}', in ${eds}${it(d.container)}.${d.place || d.publisher ? ` ${e([d.place, d.publisher].filter(Boolean).join(": "))}` : ""}${pp}.${link}`;
    }
    case "conference":
      return `${head} '${e(d.title)}', ${it(d.container)}${d.pages ? `, pp. ${e(pagesDash(d.pages))}` : ""}.${link}`;
    case "thesis":
      return `${head} ${it(d.title)}. ${e(d.genre ?? "Thesis")}${d.publisher ? `. ${e(d.publisher)}` : ""}.${link}`;
    case "web":
      return `${head} ${it(d.title)}.${link || ""}`;
    default: {
      const ed = d.edition ? ` ${e(d.edition)} edn.` : "";
      const pub = d.place || d.publisher ? ` ${e([d.place, d.publisher].filter(Boolean).join(": "))}.` : "";
      return `${head} ${it(d.title)}.${ed}${pub}${link}`;
    }
  }
}

function mlaAuthors(people: Person[]): string {
  if (people.length === 0) return "";
  if (people.length === 1) return famGiven(people[0]);
  if (people.length === 2) return `${famGiven(people[0])}, and ${givenFam(people[1])}`;
  return `${famGiven(people[0])}, et al`;
}

function mla(d: RefData): string {
  const who = d.authors.length ? `${end(e(mlaAuthors(d.authors)))} ` : "";
  const link = d.doi ? ` https://doi.org/${e(d.doi)}.` : d.url ? ` ${e(d.url)}.` : "";
  switch (d.type) {
    case "article": {
      const parts = [it(d.container), d.volume && `vol. ${e(d.volume)}`, d.issue && `no. ${e(d.issue)}`, d.year && e(d.year), d.pages && `pp. ${e(pagesDash(d.pages))}`].filter(Boolean);
      return `${who}"${end(e(d.title))}" ${parts.join(", ")}.${link}`;
    }
    case "chapter":
    case "conference": {
      const eds = d.editors?.length ? `, edited by ${e(joinList(d.editors.map(givenFam), "and", true))}` : "";
      const parts = [`${it(d.container)}${eds}`, d.publisher && e(d.publisher), d.year && e(d.year), d.pages && `pp. ${e(pagesDash(d.pages))}`].filter(Boolean);
      return `${who}"${end(e(d.title))}" ${parts.join(", ")}.${link}`;
    }
    case "web":
      return `${who}"${end(e(d.title))}" ${[it(d.container), d.year && e(d.year)].filter(Boolean).join(", ")}${d.container || d.year ? "," : ""}${link || "."}`.replace(/,\./, ".");
    case "thesis":
      return `${who}${it(d.title)}. ${[d.year && e(d.year), d.publisher && e(d.publisher), e(d.genre ?? "Thesis")].filter(Boolean).join(". ")}.${link}`;
    default:
      return `${who}${end(it(d.title))} ${[d.edition && `${e(d.edition)} ed.`, d.publisher && e(d.publisher), d.year && e(d.year)].filter(Boolean).join(", ")}.${link}`;
  }
}

function ieee(d: RefData, n: number): string {
  const names = d.authors.map(initFam);
  const who = names.length > 6 ? `${names[0]} <i>et al.</i>` : e(joinList(names, "and", names.length > 2));
  const lead = `[${n}] ${who ? `${who}, ` : ""}`;
  const doi = d.doi ? `, doi: ${e(d.doi)}` : d.url ? `. [Online]. Available: ${e(d.url)}` : "";
  switch (d.type) {
    case "article": {
      const parts = [it(d.container), d.volume && `vol. ${e(d.volume)}`, d.issue && `no. ${e(d.issue)}`, d.pages && `pp. ${e(pagesDash(d.pages))}`, d.year && e(d.year)].filter(Boolean);
      return `${lead}"${e(d.title)}," ${parts.join(", ")}${doi}.`;
    }
    case "conference":
      return `${lead}"${e(d.title)}," in ${it(d.container)}${d.year ? `, ${e(d.year)}` : ""}${d.pages ? `, pp. ${e(pagesDash(d.pages))}` : ""}${doi}.`;
    case "chapter":
      return `${lead}"${e(d.title)}," in ${it(d.container)}${d.editors?.length ? `, ${e(joinList(d.editors.map(initFam), "and", true))}, ${d.editors.length > 1 ? "Eds" : "Ed"}.` : ""}${d.place || d.publisher ? ` ${e([d.place, d.publisher].filter(Boolean).join(": "))}` : ""}${d.year ? `, ${e(d.year)}` : ""}${d.pages ? `, pp. ${e(pagesDash(d.pages))}` : ""}${doi}.`;
    case "thesis":
      return `${lead}"${e(d.title)}," ${e(d.genre ?? "Thesis")}${d.publisher ? `, ${e(d.publisher)}` : ""}${d.year ? `, ${e(d.year)}` : ""}${doi}.`;
    case "web":
      return `${lead}"${e(d.title)}," ${d.container ? `${it(d.container)}. ` : ""}${d.url ? `[Online]. Available: ${e(d.url)}` : ""}${d.accessed ? ` (accessed ${e(d.accessed)})` : ""}.`;
    default:
      return `${lead}${it(d.title)}${d.edition ? `, ${e(d.edition)} ed` : ""}. ${e([d.place, d.publisher].filter(Boolean).join(": "))}${d.year ? `, ${e(d.year)}` : ""}${doi}.`.replace(/\. ,/, ".");
  }
}

function chicagoAuthors(people: Person[]): string {
  if (people.length === 0) return "";
  if (people.length > 10) return `${[famGiven(people[0]), ...people.slice(1, 7).map(givenFam)].join(", ")}, et al`;
  const names = [famGiven(people[0]), ...people.slice(1).map(givenFam)];
  // the first author is inverted ("Smith, Jane"), so even two authors take a comma before "and"
  return names.length === 2 ? `${names[0]}, and ${names[1]}` : joinList(names, "and", true);
}

function chicago(d: RefData, suffix: string): string {
  const who = d.authors.length ? `${end(e(chicagoAuthors(d.authors)))} ` : "";
  const head = `${who}${e(yearOr(d))}${suffix}.`;
  const link = d.doi ? ` https://doi.org/${e(d.doi)}.` : d.url ? ` ${e(d.url)}.` : "";
  switch (d.type) {
    case "article":
      return `${head} "${end(e(d.title))}" ${it(d.container)}${d.volume ? ` ${e(d.volume)}` : ""}${d.issue ? ` (${e(d.issue)})` : ""}${d.pages ? `: ${e(pagesDash(d.pages))}` : ""}.${link}`;
    case "chapter":
    case "conference":
      return `${head} "${end(e(d.title))}" In ${it(d.container)}${d.editors?.length ? `, edited by ${e(joinList(d.editors.map(givenFam), "and", true))}` : ""}${d.pages ? `, ${e(pagesDash(d.pages))}` : ""}.${d.place || d.publisher ? ` ${e([d.place, d.publisher].filter(Boolean).join(": "))}.` : ""}${link}`;
    case "thesis":
      return `${head} "${end(e(d.title))}" ${e(d.genre ?? "Thesis")}${d.publisher ? `, ${e(d.publisher)}` : ""}.${link}`;
    case "web":
      return `${head} "${end(e(d.title))}"${d.container ? ` ${end(e(d.container))}` : ""}${link}`;
    default:
      return `${head} ${end(it(d.title))}${d.place || d.publisher ? ` ${e([d.place, d.publisher].filter(Boolean).join(": "))}.` : ""}${link}`;
  }
}

function vancouver(d: RefData, n: number): string {
  const names = d.authors.map(famInitTight);
  const who = names.length > 6 ? `${names.slice(0, 6).join(", ")}, et al.` : names.length ? `${names.join(", ")}.` : "";
  const lead = `${n}. ${who ? `${e(who)} ` : ""}`;
  const doi = d.doi ? ` doi:${e(d.doi)}` : d.url ? ` Available from: ${e(d.url)}` : "";
  switch (d.type) {
    case "article":
      return `${lead}${end(e(d.title))} ${d.container ? `${end(e(d.container))} ` : ""}${e(yearOr(d, ""))}${d.volume ? `;${e(d.volume)}` : ""}${d.issue ? `(${e(d.issue)})` : ""}${d.pages ? `:${e(d.pages.replace(/\s*[-–]+\s*/g, "-"))}` : ""}.${doi}`;
    case "chapter":
      return `${lead}${end(e(d.title))} In: ${d.editors?.length ? `${e(d.editors.map(famInitTight).join(", "))}, editor${d.editors.length > 1 ? "s" : ""}. ` : ""}${d.container ? `${end(e(d.container))} ` : ""}${e([d.place, d.publisher].filter(Boolean).join(": "))}; ${e(yearOr(d, ""))}.${d.pages ? ` p. ${e(d.pages.replace(/\s*[-–]+\s*/g, "-"))}.` : ""}${doi}`;
    case "web":
      return `${lead}${end(e(d.title))} [Internet]. ${d.container ? `${end(e(d.container))} ` : ""}${d.year ? `${e(d.year)}` : ""}${d.accessed ? ` [cited ${e(d.accessed)}]` : ""}.${d.url ? ` Available from: ${e(d.url)}` : ""}`;
    default:
      return `${lead}${end(e(d.title))} ${d.edition ? `${e(d.edition)} ed. ` : ""}${e([d.place, d.publisher].filter(Boolean).join(": "))}${d.place || d.publisher ? "; " : ""}${e(yearOr(d, ""))}.${doi}`;
  }
}

// ---------------------------------------------------------------------------
// Bibliography and in-text citations
// ---------------------------------------------------------------------------

const sortName = (d: RefData) => `${familyOf(d.authors[0] ?? { literal: d.title })} ${d.authors.slice(1).map(familyOf).join(" ")}`.toLowerCase();

export interface Bibliography {
  /** The reference list, in its printed order, as HTML strings. */
  entries: { key: string; html: string }[];
  /** In-text citation HTML for a cluster of keys, e.g. ["smith2020", "lee2019"]. Unknown keys show as [?key]. */
  cite: (keys: string[]) => string;
  /** Numbers (numeric styles) by key. */
  numbers: Map<string, number>;
}

/**
 * Build the reference list and the in-text citation function. `citedOrder` is the order keys are first cited in the
 * text (numeric styles number by it; references never cited are listed after the cited ones).
 */
export function buildBibliography(refs: StoredReference[], style: CitationStyle, citedOrder: string[]): Bibliography {
  const byKey = new Map(refs.map((r) => [r.key, r.data]));
  const numbers = new Map<string, number>();

  if (isNumericStyle(style)) {
    const order = [...citedOrder.filter((k) => byKey.has(k)), ...refs.map((r) => r.key).filter((k) => !citedOrder.includes(k))];
    const unique = [...new Set(order)];
    unique.forEach((k, i) => numbers.set(k, i + 1));
    const entries = unique.map((k) => ({ key: k, html: style === "ieee" ? ieee(byKey.get(k)!, numbers.get(k)!) : vancouver(byKey.get(k)!, numbers.get(k)!) }));
    const cite = (keys: string[]) => {
      const nums = keys.map((k) => numbers.get(k));
      const parts = keys.map((k, i) => (nums[i] ? String(nums[i]) : `?${e(k)}`));
      return style === "ieee" ? parts.map((p) => `[${p}]`).join(", ") : `(${compressRanges(parts)})`;
    };
    return { entries, cite, numbers };
  }

  // Author-date and MLA: alphabetical; same first-author label + year gets a/b suffixes (not MLA).
  const sorted = [...refs].sort((a, b) => sortName(a.data).localeCompare(sortName(b.data)) || (a.data.year ?? "").localeCompare(b.data.year ?? "") || a.data.title.localeCompare(b.data.title));
  const suffix = new Map<string, string>();
  if (style !== "mla") {
    const groups = new Map<string, string[]>();
    for (const r of sorted) {
      const g = `${inTextNames(r.data, style)}|${r.data.year ?? ""}`;
      groups.set(g, [...(groups.get(g) ?? []), r.key]);
    }
    for (const keys of groups.values()) if (keys.length > 1) keys.forEach((k, i) => suffix.set(k, String.fromCharCode(97 + (i % 26))));
  }
  const entries = sorted.map((r) => {
    const sx = suffix.get(r.key) ?? "";
    const html = style === "apa" ? apa(r.data, sx) : style === "harvard" ? harvard(r.data, sx) : style === "mla" ? mla(r.data) : chicago(r.data, sx);
    return { key: r.key, html };
  });
  const cite = (keys: string[]) => {
    const parts = keys.map((k) => {
      const d = byKey.get(k);
      if (!d) return `?${e(k)}`;
      const names = e(inTextNames(d, style));
      if (style === "mla") return names;
      const year = `${e(yearOr(d))}${suffix.get(k) ?? ""}`;
      return style === "chicago" ? `${names} ${year}` : `${names}, ${year}`;
    });
    return `(${parts.join("; ")})`;
  };
  return { entries, cite, numbers };
}

function inTextNames(d: RefData, style: CitationStyle): string {
  const fams = d.authors.map(familyOf);
  if (fams.length === 0) return shortTitle(d.title);
  const and = style === "apa" ? "&" : "and";
  if (fams.length === 1) return fams[0];
  if (fams.length === 2) return `${fams[0]} ${and} ${fams[1]}`;
  if (style === "chicago" && fams.length === 3) return `${fams[0]}, ${fams[1]}, and ${fams[2]}`;
  return `${fams[0]} et al.`;
}

const shortTitle = (t: string) => {
  const words = t.split(/\s+/);
  return words.length > 4 ? `${words.slice(0, 4).join(" ")}…` : t;
};

/** "1, 2, 3, 5" -> "1-3, 5" (Vancouver). */
function compressRanges(parts: string[]): string {
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return parts.join(", ");
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : sorted.slice(i, j + 1).join(", "));
    i = j;
  }
  return out.join(", ");
}

// ---------------------------------------------------------------------------
// Citation keys
// ---------------------------------------------------------------------------

const ascii = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const STOP = new Set(["a", "an", "the", "of", "on", "in", "and", "for", "to", "with", "from", "by", "at"]);

/** smith2020effects, unique among `taken` (adds b, c, …). */
export function makeCiteKey(d: RefData, taken: Set<string>): string {
  const fam = ascii(familyOf(d.authors[0] ?? { literal: "anon" })).slice(0, 20) || "anon";
  const word = ascii(d.title.split(/\s+/).find((w) => !STOP.has(w.toLowerCase())) ?? "").slice(0, 16);
  const base = `${fam}${d.year ?? "nd"}${word}`;
  if (!taken.has(base)) return base;
  for (let i = 1; i < 26 * 26; i++) {
    const k = `${base}${i < 26 ? String.fromCharCode(97 + i) : `${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`}`;
    if (!taken.has(k)) return k;
  }
  return `${base}${Date.now().toString(36)}`;
}

export function isCiteKey(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_:.-]{1,64}$/.test(v);
}

// ---------------------------------------------------------------------------
// Importers
// ---------------------------------------------------------------------------

/** Strip BibTeX braces and the common accent commands. */
function unTex(v: string): string {
  const accents: Record<string, Record<string, string>> = {
    "'": { a: "á", e: "é", i: "í", o: "ó", u: "ú", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", c: "ć", n: "ń", s: "ś", z: "ź" },
    "`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù" },
    '"': { a: "ä", e: "ë", i: "ï", o: "ö", u: "ü", A: "Ä", O: "Ö", U: "Ü" },
    "^": { a: "â", e: "ê", i: "î", o: "ô", u: "û" },
    "~": { a: "ã", n: "ñ", o: "õ", N: "Ñ" },
    c: { c: "ç", C: "Ç" },
  };
  return v
    .replace(/\\([`'"^~]|c\s)\s*\{?\\?([A-Za-z])\}?/g, (_m, acc: string, ch: string) => accents[acc.trim()]?.[ch] ?? ch)
    .replace(/\\&/g, "&")
    .replace(/\\(textit|textbf|emph|textrm|mathrm)\s*/g, "")
    .replace(/[{}]/g, "")
    .replace(/~/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BIB_TYPES: Record<string, RefType> = {
  article: "article",
  book: "book",
  inbook: "chapter",
  incollection: "chapter",
  inproceedings: "conference",
  conference: "conference",
  proceedings: "conference",
  phdthesis: "thesis",
  mastersthesis: "thesis",
  thesis: "thesis",
  techreport: "report",
  report: "report",
  online: "web",
  electronic: "web",
  webpage: "web",
  misc: "web",
};

/** Parse BibTeX (from Zotero, Mendeley, Google Scholar, JabRef). Entries it can't read are skipped. */
export function parseBibtex(text: string): { key: string; data: RefData }[] {
  const out: { key: string; data: RefData }[] = [];
  let i = 0;
  while (i < text.length && out.length < 500) {
    const at = text.indexOf("@", i);
    if (at < 0) break;
    const m = /^@\s*([A-Za-z]+)\s*([{(])/.exec(text.slice(at, at + 40));
    if (!m) {
      i = at + 1;
      continue;
    }
    const type = m[1].toLowerCase();
    const j = at + m[0].length;
    // find the matching close of the entry
    let depth = 1;
    let k = j;
    let inQuote = false;
    for (; k < text.length && depth > 0; k++) {
      const ch = text[k];
      if (ch === '"' && text[k - 1] !== "\\" && depth === 1) inQuote = !inQuote;
      if (inQuote) continue;
      if (ch === "{" || ch === "(") depth++;
      else if (ch === "}" || ch === ")") depth--;
    }
    const body = text.slice(j, k - 1);
    i = k;
    if (type === "comment" || type === "string" || type === "preamble") continue;
    const comma = body.indexOf(",");
    if (comma < 0) continue;
    const key = body.slice(0, comma).trim();
    const fields: Record<string, string> = {};
    let p = comma + 1;
    while (p < body.length) {
      const fm = /^\s*([A-Za-z][\w-]*)\s*=\s*/.exec(body.slice(p));
      if (!fm) break;
      const name = fm[1].toLowerCase();
      p += fm[0].length;
      let value = "";
      if (body[p] === "{") {
        let d = 0;
        let q = p;
        for (; q < body.length; q++) {
          if (body[q] === "{") d++;
          else if (body[q] === "}") {
            d--;
            if (d === 0) break;
          }
        }
        value = body.slice(p + 1, q);
        p = q + 1;
      } else if (body[p] === '"') {
        let q = p + 1;
        while (q < body.length && !(body[q] === '"' && body[q - 1] !== "\\")) q++;
        value = body.slice(p + 1, q);
        p = q + 1;
      } else {
        const vm = /^[^,]*/.exec(body.slice(p));
        value = vm ? vm[0] : "";
        p += value.length;
      }
      fields[name] = unTex(value);
      const next = body.indexOf(",", p);
      if (next < 0) break;
      p = next + 1;
    }
    const people = (v: string | undefined) => (v ? v.split(/\s+and\s+/i).map((n) => parseName(n)).filter((x) => familyOf(x)) : []);
    const raw = {
      type: BIB_TYPES[type] ?? "article",
      authors: people(fields.author),
      editors: people(fields.editor),
      title: fields.title,
      container: fields.journal ?? fields.journaltitle ?? fields.booktitle ?? fields.howpublished,
      year: fields.year ?? fields.date,
      volume: fields.volume,
      issue: fields.number ?? fields.issue,
      pages: fields.pages?.replace(/-+/g, "–"),
      edition: fields.edition,
      publisher: fields.publisher ?? fields.school ?? fields.institution ?? fields.organization,
      place: fields.address ?? fields.location,
      doi: fields.doi,
      url: fields.url,
      isbn: fields.isbn,
      genre: type === "phdthesis" ? "PhD thesis" : type === "mastersthesis" ? "Master's thesis" : fields.type,
      accessed: fields.urldate,
    };
    const data = sanitizeRef(raw);
    if (data) out.push({ key, data });
  }
  return out;
}

const RIS_TYPES: Record<string, RefType> = {
  JOUR: "article",
  JFULL: "article",
  MGZN: "article",
  NEWS: "article",
  BOOK: "book",
  EBOOK: "book",
  CHAP: "chapter",
  ECHAP: "chapter",
  CONF: "conference",
  CPAPER: "conference",
  THES: "thesis",
  RPRT: "report",
  GOVDOC: "report",
  ELEC: "web",
  WEB: "web",
  BLOG: "web",
};

/** Parse RIS (EndNote, Zotero, Mendeley, most databases). */
export function parseRis(text: string): { key: string; data: RefData }[] {
  const out: { key: string; data: RefData }[] = [];
  let cur: Record<string, string[]> | null = null;
  const flush = () => {
    if (!cur) return;
    const f = (k: string) => cur![k]?.[0];
    const type = RIS_TYPES[(f("TY") ?? "").toUpperCase()] ?? "article";
    const sp = f("SP");
    const ep = f("EP");
    const raw = {
      type,
      authors: [...(cur.AU ?? []), ...(cur.A1 ?? [])].map(parseName),
      editors: [...(cur.ED ?? []), ...(cur.A2 && type === "chapter" ? cur.A2 : [])].map(parseName),
      title: f("TI") ?? f("T1"),
      container: f("JO") ?? f("JF") ?? f("T2") ?? f("BT") ?? f("JA"),
      year: (f("PY") ?? f("Y1") ?? f("DA"))?.match(/\d{4}/)?.[0],
      volume: f("VL"),
      issue: f("IS"),
      pages: sp ? (ep ? `${sp}–${ep}` : sp) : undefined,
      edition: f("ET"),
      publisher: f("PB"),
      place: f("CY"),
      doi: f("DO"),
      url: f("UR"),
      isbn: f("SN"),
      genre: type === "thesis" ? f("M3") : undefined,
    };
    const data = sanitizeRef(raw);
    if (data) out.push({ key: f("ID") ?? "", data });
    cur = null;
  };
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{2}-\s?(.*)$/.exec(line);
    if (!m) continue;
    const [, tag, value] = m;
    if (tag === "TY") {
      flush();
      cur = {};
    }
    if (tag === "ER") {
      flush();
      continue;
    }
    if (!cur) continue;
    (cur[tag] ??= []).push(value.trim());
    if (out.length >= 500) break;
  }
  flush();
  return out;
}

const CSL_TYPES: Record<string, RefType> = {
  "article-journal": "article",
  "article-magazine": "article",
  "article-newspaper": "article",
  article: "article",
  book: "book",
  chapter: "chapter",
  "paper-conference": "conference",
  thesis: "thesis",
  report: "report",
  webpage: "web",
  "post-weblog": "web",
};

const cslYear = (v: unknown): string | undefined => {
  const parts = (v as { "date-parts"?: unknown[][] } | undefined)?.["date-parts"];
  const y = Array.isArray(parts) && Array.isArray(parts[0]) ? parts[0][0] : undefined;
  return typeof y === "number" || typeof y === "string" ? String(y) : undefined;
};

const cslPeople = (v: unknown): Person[] =>
  Array.isArray(v)
    ? v
        .map((p) => {
          const o = p as Record<string, unknown>;
          if (typeof o.literal === "string") return { literal: o.literal };
          if (typeof o.name === "string") return parseName(o.name);
          return { family: typeof o.family === "string" ? o.family : undefined, given: typeof o.given === "string" ? o.given : undefined };
        })
        .filter((p) => familyOf(p))
    : [];

/** One CSL-JSON item (Zotero "CSL JSON" export, citation.js, Crossref's citeproc output). */
export function fromCsl(item: unknown): RefData | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  return sanitizeRef({
    type: CSL_TYPES[String(o.type)] ?? "article",
    authors: cslPeople(o.author),
    editors: cslPeople(o.editor),
    title: first(o.title),
    container: first(o["container-title"]),
    year: cslYear(o.issued) ?? cslYear(o["published-print"]) ?? cslYear(o["published-online"]) ?? cslYear(o.published),
    volume: o.volume,
    issue: o.issue,
    pages: o.page,
    edition: o.edition,
    publisher: o.publisher,
    place: o["publisher-place"],
    doi: o.DOI,
    url: o.URL,
    isbn: first(o.ISBN),
    genre: o.genre,
  });
}

export function parseCslJson(text: string): { key: string; data: RefData }[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const items = Array.isArray(raw) ? raw : [raw];
  return items
    .slice(0, 500)
    .map((it) => ({ key: typeof (it as { id?: unknown })?.id === "string" ? (it as { id: string }).id : "", data: fromCsl(it) }))
    .filter((x): x is { key: string; data: RefData } => x.data !== null);
}

/** Whatever the student pasted or uploaded: CSL-JSON, RIS or BibTeX, detected by its shape. */
export function parseReferenceFile(text: string): { format: "csl" | "ris" | "bibtex" | null; items: { key: string; data: RefData }[] } {
  const t = text.trim();
  if (t.startsWith("[") || t.startsWith("{")) {
    const items = parseCslJson(t);
    if (items.length) return { format: "csl", items };
  }
  if (/^TY\s{2}-/m.test(t)) return { format: "ris", items: parseRis(t) };
  if (/@\s*[A-Za-z]+\s*[{(]/.test(t)) return { format: "bibtex", items: parseBibtex(t) };
  return { format: null, items: [] };
}

/** A Crossref /works/{doi} `message`. */
export function fromCrossref(message: unknown): RefData | null {
  if (!message || typeof message !== "object") return null;
  const m = message as Record<string, unknown>;
  const type = String(m.type ?? "");
  const mapped: Record<string, RefType> = {
    "journal-article": "article",
    book: "book",
    monograph: "book",
    "edited-book": "book",
    "book-chapter": "chapter",
    "proceedings-article": "conference",
    dissertation: "thesis",
    report: "report",
    "posted-content": "article",
  };
  const base = fromCsl(m);
  return base ? { ...base, type: mapped[type] ?? base.type } : null;
}

/** An OpenAlex work. */
export function fromOpenAlex(work: unknown): RefData | null {
  if (!work || typeof work !== "object") return null;
  const w = work as Record<string, unknown>;
  const authorships = Array.isArray(w.authorships) ? w.authorships : [];
  const loc = (w.primary_location as { source?: { display_name?: string; host_organization_name?: string } } | null)?.source;
  const bib = (w.biblio ?? {}) as Record<string, string | null>;
  const typeMap: Record<string, RefType> = { article: "article", book: "book", "book-chapter": "chapter", dissertation: "thesis", report: "report", preprint: "article", review: "article" };
  return sanitizeRef({
    type: typeMap[String(w.type)] ?? "article",
    authors: authorships.map((a) => parseName(String((a as { author?: { display_name?: string } }).author?.display_name ?? ""))).filter((p) => familyOf(p)),
    title: w.display_name ?? w.title,
    container: loc?.display_name,
    year: w.publication_year,
    volume: bib.volume ?? undefined,
    issue: bib.issue ?? undefined,
    pages: bib.first_page ? (bib.last_page && bib.last_page !== bib.first_page ? `${bib.first_page}–${bib.last_page}` : bib.first_page) : undefined,
    publisher: loc?.host_organization_name,
    doi: w.doi,
  });
}
