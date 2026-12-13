import "server-only";

import { fromCrossref, fromOpenAlex, normalizeDoi, parseName, sanitizeRef, type RefData } from "@/lib/research/citations";

/**
 * The literature finder and reference checks, against real scholarly indexes only: OpenAlex, Crossref and Semantic
 * Scholar. Every result is a record those services returned; nothing is written by AI, so no source can be invented.
 * No account details of the student are sent.
 */

const UA = "MYHitchLens-ResearchStudio/1.0 (+https://www.myhitchlens.com.au)";
const TIMEOUT_MS = 9_000;

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const body = res.ok ? await res.json().catch(() => null) : null;
  return { status: res.status, body };
}

export const LITERATURE_SOURCES = ["openalex", "crossref", "semantic_scholar"] as const;
export type LiteratureSource = (typeof LITERATURE_SOURCES)[number];

export interface LiteratureResult {
  /** Where the record came from, for the student to see. */
  source: LiteratureSource;
  data: RefData;
  abstract: string | null;
  citedBy: number | null;
  /** A free full-text link when the index knows one. */
  openAccessUrl: string | null;
  landingUrl: string | null;
}

export interface LiteratureQuery {
  query: string;
  source: LiteratureSource;
  yearFrom?: number;
  openAccessOnly?: boolean;
}

/** OpenAlex keeps abstracts as an inverted index; put the words back in order. */
export function abstractFromInvertedIndex(index: unknown, maxChars = 900): string | null {
  if (!index || typeof index !== "object") return null;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const p of positions) if (typeof p === "number" && p >= 0 && p < 5000) words[p] = word;
  }
  const text = words.filter(Boolean).join(" ").trim();
  if (!text) return null;
  return text.length > maxChars ? `${text.slice(0, maxChars).replace(/\s+\S*$/, "")}…` : text;
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export async function searchLiterature(q: LiteratureQuery): Promise<{ ok: true; results: LiteratureResult[] } | { ok: false; error: string }> {
  const query = q.query.replace(/\s+/g, " ").trim().slice(0, 300);
  if (query.length < 3) return { ok: false, error: "Type a few words to search for." };
  const yearFrom = q.yearFrom && q.yearFrom > 1800 && q.yearFrom <= new Date().getFullYear() ? Math.floor(q.yearFrom) : undefined;
  try {
    if (q.source === "crossref") return { ok: true, results: await crossrefSearch(query, yearFrom) };
    if (q.source === "semantic_scholar") return { ok: true, results: await semanticSearch(query, yearFrom, q.openAccessOnly) };
    return { ok: true, results: await openAlexSearch(query, yearFrom, q.openAccessOnly) };
  } catch (err) {
    console.error("[literature] search failed", q.source, err);
    if (err instanceof Error && /\b429\b/.test(err.message)) {
      return { ok: false, error: "This index is busy right now (too many searches). Try again in a minute, or switch to another source." };
    }
    return { ok: false, error: "The index didn't answer. Try again, or switch to another source." };
  }
}

async function openAlexSearch(query: string, yearFrom?: number, oaOnly?: boolean): Promise<LiteratureResult[]> {
  const filters = ["type:article|book|book-chapter|dissertation|report|preprint|review"];
  if (yearFrom) filters.push(`from_publication_date:${yearFrom}-01-01`);
  if (oaOnly) filters.push("is_oa:true");
  const params = new URLSearchParams({
    search: query,
    per_page: "15",
    filter: filters.join(","),
    select: "id,display_name,publication_year,doi,type,authorships,primary_location,biblio,cited_by_count,open_access,abstract_inverted_index",
  });
  // A free OpenAlex API key lifts the shared-IP rate limit (429s on hosted servers); the mailto joins the polite pool.
  if (process.env.OPENALEX_API_KEY) params.set("api_key", process.env.OPENALEX_API_KEY);
  if (process.env.OAI_ADMIN_EMAIL) params.set("mailto", process.env.OAI_ADMIN_EMAIL);
  const { status, body } = await getJson(`https://api.openalex.org/works?${params}`);
  if (status !== 200) throw new Error(`OpenAlex ${status}`);
  const works = ((body as { results?: unknown[] })?.results ?? []).slice(0, 15);
  return works
    .map((w): LiteratureResult | null => {
      const data = fromOpenAlex(w);
      if (!data) return null;
      const o = w as { abstract_inverted_index?: unknown; cited_by_count?: number; open_access?: { oa_url?: string | null }; id?: string };
      return {
        source: "openalex" as const,
        data,
        abstract: abstractFromInvertedIndex(o.abstract_inverted_index),
        citedBy: typeof o.cited_by_count === "number" ? o.cited_by_count : null,
        openAccessUrl: o.open_access?.oa_url ?? null,
        landingUrl: data.doi ? `https://doi.org/${data.doi}` : (o.id ?? null),
      };
    })
    .filter((r): r is LiteratureResult => r !== null);
}

async function crossrefSearch(query: string, yearFrom?: number): Promise<LiteratureResult[]> {
  const params = new URLSearchParams({ "query.bibliographic": query, rows: "15", select: "DOI,title,author,container-title,issued,volume,issue,page,type,publisher,abstract,is-referenced-by-count,URL" });
  if (yearFrom) params.set("filter", `from-pub-date:${yearFrom}`);
  const { status, body } = await getJson(`https://api.crossref.org/works?${params}`);
  if (status !== 200) throw new Error(`Crossref ${status}`);
  const items = ((body as { message?: { items?: unknown[] } })?.message?.items ?? []).slice(0, 15);
  return items
    .map((it): LiteratureResult | null => {
      const data = fromCrossref(it);
      if (!data) return null;
      const o = it as { abstract?: string; "is-referenced-by-count"?: number };
      const abs = o.abstract ? stripTags(o.abstract) : null;
      return {
        source: "crossref" as const,
        data,
        abstract: abs ? (abs.length > 900 ? `${abs.slice(0, 900)}…` : abs) : null,
        citedBy: typeof o["is-referenced-by-count"] === "number" ? o["is-referenced-by-count"] : null,
        openAccessUrl: null,
        landingUrl: data.doi ? `https://doi.org/${data.doi}` : null,
      };
    })
    .filter((r): r is LiteratureResult => r !== null);
}

async function semanticSearch(query: string, yearFrom?: number, oaOnly?: boolean): Promise<LiteratureResult[]> {
  const params = new URLSearchParams({ query, limit: "15", fields: "title,year,authors,venue,externalIds,citationCount,abstract,openAccessPdf,publicationTypes,journal,url" });
  if (yearFrom) params.set("year", `${yearFrom}-`);
  if (oaOnly) params.set("openAccessPdf", "");
  const { status, body } = await getJson(`https://api.semanticscholar.org/graph/v1/paper/search?${params}`);
  if (status === 429) throw new Error("Semantic Scholar is busy (429)");
  if (status !== 200) throw new Error(`Semantic Scholar ${status}`);
  const papers = ((body as { data?: unknown[] })?.data ?? []).slice(0, 15);
  return papers
    .map((p): LiteratureResult | null => {
      const o = p as {
        title?: string;
        year?: number;
        authors?: { name?: string }[];
        venue?: string;
        journal?: { name?: string; volume?: string; pages?: string } | null;
        externalIds?: { DOI?: string };
        citationCount?: number;
        abstract?: string | null;
        openAccessPdf?: { url?: string } | null;
        publicationTypes?: string[] | null;
        url?: string;
      };
      const conference = o.publicationTypes?.includes("Conference");
      const data = sanitizeRef({
        type: conference ? "conference" : "article",
        authors: (o.authors ?? []).map((a) => parseName(a.name ?? "")),
        title: o.title,
        container: o.journal?.name || o.venue,
        year: o.year,
        volume: o.journal?.volume,
        pages: o.journal?.pages?.trim(),
        doi: o.externalIds?.DOI,
      });
      if (!data) return null;
      const abs = o.abstract ?? null;
      return {
        source: "semantic_scholar" as const,
        data,
        abstract: abs ? (abs.length > 900 ? `${abs.slice(0, 900)}…` : abs) : null,
        citedBy: typeof o.citationCount === "number" ? o.citationCount : null,
        openAccessUrl: o.openAccessPdf?.url ?? null,
        landingUrl: data.doi ? `https://doi.org/${data.doi}` : (o.url ?? null),
      };
    })
    .filter((r): r is LiteratureResult => r !== null);
}

export interface DoiLookup {
  status: "found" | "not_found" | "error";
  data?: RefData;
  retracted: boolean;
}

/** Retraction as Crossref records it: an update of type retraction/withdrawal, or a "RETRACTED" title. */
export function isRetractedCrossref(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const m = message as { "updated-by"?: { type?: string }[]; title?: string[]; relation?: Record<string, unknown> };
  if ((m["updated-by"] ?? []).some((u) => /retraction|withdrawal|removal/i.test(String(u?.type ?? "")))) return true;
  if (m.relation && Object.keys(m.relation).some((k) => /retract/i.test(k))) return true;
  return /^\s*retracted\b/i.test(m.title?.[0] ?? "");
}

/** Look a DOI up in Crossref: is it registered, what is it, and has it been retracted. */
export async function lookupDoi(raw: string): Promise<DoiLookup> {
  const doi = normalizeDoi(raw);
  if (!doi) return { status: "not_found", retracted: false };
  try {
    const { status, body } = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (status === 404) return { status: "not_found", retracted: false };
    if (status !== 200) return { status: "error", retracted: false };
    const message = (body as { message?: unknown })?.message;
    const data = fromCrossref(message);
    return data ? { status: "found", data: { ...data, doi }, retracted: isRetractedCrossref(message) } : { status: "error", retracted: false };
  } catch {
    return { status: "error", retracted: false };
  }
}

/** Run `fn` over `items`, `limit` at a time. */
export async function mapLimit<T, U>(items: T[], limit: number, fn: (item: T) => Promise<U>): Promise<U[]> {
  const out: U[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** ISBN-10 or ISBN-13 with a valid check digit, as digits (X allowed last in ISBN-10); null otherwise. */
export function normalizeIsbn(raw: string): string | null {
  const s = String(raw ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = s.split("").reduce((n, c, i) => n + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0 ? s : null;
  }
  if (/^\d{13}$/.test(s)) {
    const sum = s.split("").reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? s : null;
  }
  return null;
}

/** Look a book up by ISBN in Open Library (a real catalogue record, or nothing). */
export async function lookupIsbn(raw: string): Promise<{ status: "found" | "not_found" | "error"; data?: RefData }> {
  const isbn = normalizeIsbn(raw);
  if (!isbn) return { status: "not_found" };
  try {
    const params = new URLSearchParams({ bibkeys: `ISBN:${isbn}`, format: "json", jscmd: "data" });
    const { status, body } = await getJson(`https://openlibrary.org/api/books?${params}`);
    if (status !== 200) return { status: "error" };
    const rec = (body as Record<string, unknown> | null)?.[`ISBN:${isbn}`] as
      | { title?: string; subtitle?: string; authors?: { name?: string }[]; publishers?: { name?: string }[]; publish_places?: { name?: string }[]; publish_date?: string; number_of_pages?: number }
      | undefined;
    if (!rec?.title) return { status: "not_found" };
    const year = /\b(1[5-9]\d\d|20\d\d)\b/.exec(rec.publish_date ?? "")?.[1];
    const data = sanitizeRef({
      type: "book",
      authors: (rec.authors ?? []).map((a) => parseName(a.name ?? "")),
      title: rec.subtitle ? `${rec.title}: ${rec.subtitle}` : rec.title,
      year,
      publisher: rec.publishers?.[0]?.name,
      place: rec.publish_places?.[0]?.name,
      isbn,
    });
    return data ? { status: "found", data } : { status: "not_found" };
  } catch {
    return { status: "error" };
  }
}

/** A DOI inside a link (doi.org, or a publisher URL that carries one). */
export function doiFromUrl(url: string): string | undefined {
  let text = String(url ?? "");
  try {
    text = decodeURIComponent(text);
  } catch {
    // keep the raw text
  }
  const m = /(10\.\d{4,9}\/[^\s?#"<>]+)/.exec(text);
  return m ? normalizeDoi(m[1].replace(/[.)]+$/, "")) : undefined;
}
