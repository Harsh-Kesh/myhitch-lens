/**
 * Scholarly metadata for Lens Academic (plan phase 5): Crossref DOI deposits and Dublin Core records for university
 * repositories (OAI-PMH). Pure functions, no database; server side only (uses Buffer).
 */

export function xmlEscape(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

export interface ScholarlyArticle {
  id: string;
  slug: string;
  title: string;
  summary: string;
  author: { name: string; orcid: string | null };
  institution: { name: string; slug: string } | null;
  department: string | null;
  contentType: string;
  language: string;
  license: string;
  publishedAt: Date;
  updatedAt: Date;
  url: string;
  doi: string | null;
  tags: string[];
}

/** A DOI suffix for an article: stable, short, and not guessable from the title. "10.5555/lens.ck1abc". */
export function doiFor(prefix: string, articleId: string): string {
  return `${prefix}/lens.${articleId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

export function isDoiPrefix(p: string): boolean {
  return /^10\.\d{4,9}$/.test(p);
}

/** Split a display name into given and family names the way Crossref wants them (best effort). */
export function splitName(name: string): { given: string | null; surname: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { given: null, surname: parts[0] ?? "Unknown" };
  return { given: parts.slice(0, -1).join(" "), surname: parts[parts.length - 1] };
}

/**
 * A Crossref deposit (schema 5.3.1) registering the article as a posted content item ("other": a Lens article is not
 * a journal article). `batchId` must be unique per deposit.
 */
export function crossrefDepositXml(a: ScholarlyArticle, opts: { doi: string; batchId: string; depositor: { name: string; email: string }; registrant: string; now: Date }): string {
  const name = splitName(a.author.name);
  const d = a.publishedAt;
  const ts = opts.now.toISOString().replace(/\D/g, "").slice(0, 14);
  return `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="5.3.1" xmlns="http://www.crossref.org/schema/5.3.1" xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.crossref.org/schema/5.3.1 http://www.crossref.org/schemas/crossref5.3.1.xsd">
  <head>
    <doi_batch_id>${xmlEscape(opts.batchId)}</doi_batch_id>
    <timestamp>${ts}</timestamp>
    <depositor>
      <depositor_name>${xmlEscape(opts.depositor.name)}</depositor_name>
      <email_address>${xmlEscape(opts.depositor.email)}</email_address>
    </depositor>
    <registrant>${xmlEscape(opts.registrant)}</registrant>
  </head>
  <body>
    <posted_content type="other" language="${xmlEscape(a.language.slice(0, 2))}">
      <contributors>
        <person_name sequence="first" contributor_role="author">
${name.given ? `          <given_name>${xmlEscape(name.given)}</given_name>\n` : ""}          <surname>${xmlEscape(name.surname)}</surname>
${a.institution ? `          <affiliations><institution><institution_name>${xmlEscape(a.institution.name)}</institution_name></institution></affiliations>\n` : ""}${a.author.orcid ? `          <ORCID>https://orcid.org/${xmlEscape(a.author.orcid)}</ORCID>\n` : ""}        </person_name>
      </contributors>
      <titles>
        <title>${xmlEscape(a.title)}</title>
      </titles>
      <posted_date>
        <month>${d.getUTCMonth() + 1}</month>
        <day>${d.getUTCDate()}</day>
        <year>${d.getUTCFullYear()}</year>
      </posted_date>
${a.institution ? `      <institution><institution_name>${xmlEscape(a.institution.name)}</institution_name></institution>\n` : ""}${a.summary ? `      <jats:abstract><jats:p>${xmlEscape(a.summary)}</jats:p></jats:abstract>\n` : ""}      <doi_data>
        <doi>${xmlEscape(opts.doi)}</doi>
        <resource>${xmlEscape(a.url)}</resource>
      </doi_data>
    </posted_content>
  </body>
</doi_batch>
`;
}

/** One Dublin Core record (oai_dc) for OAI-PMH and the repository export. */
export function dublinCoreXml(a: ScholarlyArticle): string {
  const el = (tag: string, v: string | null | undefined) => (v ? `      <dc:${tag}>${xmlEscape(v)}</dc:${tag}>\n` : "");
  return (
    `    <oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.openarchives.org/OAI/2.0/oai_dc/ http://www.openarchives.org/OAI/2.0/oai_dc.xsd">\n` +
    el("title", a.title) +
    el("creator", a.author.name) +
    a.tags.map((t) => el("subject", t)).join("") +
    el("description", a.summary) +
    el("publisher", a.institution ? `${a.institution.name} (MYHitch Lens)` : "MYHitch Lens") +
    el("contributor", a.department) +
    el("date", a.publishedAt.toISOString().slice(0, 10)) +
    el("type", a.contentType) +
    el("format", "text/html") +
    el("identifier", a.url) +
    el("identifier", a.doi ? `https://doi.org/${a.doi}` : null) +
    el("identifier", a.author.orcid ? `https://orcid.org/${a.author.orcid}` : null) +
    el("language", a.language) +
    el("rights", a.license) +
    `    </oai_dc:dc>\n`
  );
}

export const OAI_ID_PREFIX = "oai:lens.myhitch:";

export const oaiIdentifier = (articleId: string) => `${OAI_ID_PREFIX}${articleId}`;

export function articleIdFromOai(identifier: string): string | null {
  return identifier.startsWith(OAI_ID_PREFIX) ? identifier.slice(OAI_ID_PREFIX.length).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || null : null;
}

/** OAI-PMH resumption tokens: an opaque "<offset>.<set>.<from>.<until>" in base64url. */
export function encodeToken(t: { offset: number; set: string; from: string; until: string }): string {
  return Buffer.from(JSON.stringify(t)).toString("base64url");
}

export function decodeToken(s: string): { offset: number; set: string; from: string; until: string } | null {
  try {
    const t = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof t.offset !== "number" || !Number.isInteger(t.offset) || t.offset < 0) return null;
    if (typeof t.set !== "string" || typeof t.from !== "string" || typeof t.until !== "string") return null;
    return { offset: t.offset, set: t.set, from: t.from, until: t.until };
  } catch {
    return null;
  }
}

/** OAI-PMH dates: YYYY-MM-DD or YYYY-MM-DDThh:mm:ssZ. Returns the Date, or null when it isn't one. */
export function parseOaiDate(s: string, endOfDay: boolean): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const t = Date.parse(`${s}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
    return Number.isNaN(t) ? null : new Date(t);
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t);
  }
  return null;
}
