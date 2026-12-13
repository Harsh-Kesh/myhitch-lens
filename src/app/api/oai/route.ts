import { prisma } from "@/lib/prisma";
import {
  articleIdFromOai,
  decodeToken,
  dublinCoreXml,
  encodeToken,
  oaiIdentifier,
  parseOaiDate,
  xmlEscape,
  type ScholarlyArticle,
} from "@/lib/scholarly";
import { scholarlyArticles } from "@/lib/scholarlyRecords";

export const dynamic = "force-dynamic";

/**
 * OAI-PMH 2.0 (https://www.openarchives.org/OAI/openarchivesprotocol.html), so university repositories can harvest
 * their Lens Academic articles (plan phase 5, "export to university repositories"). Public and read-only, oai_dc only.
 * Each institution is a set (its slug). Only articles shown on public Lens are listed; an institution that keeps its
 * articles to the Lens Academic feed exports them from its Institution Console instead.
 */

const PAGE = 100;
const VERBS = ["Identify", "ListMetadataFormats", "ListSets", "ListIdentifiers", "ListRecords", "GetRecord"];

const base = () => `${(process.env.AUTH_URL ?? "https://lens.myhitch.com.au").replace(/\/+$/, "")}/api/oai`;

function wrap(requestXml: string, body: string): Response {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.openarchives.org/OAI/2.0/ http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd">
  <responseDate>${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}</responseDate>
  ${requestXml}
${body}
</OAI-PMH>
`;
  return new Response(xml, { headers: { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" } });
}

const error = (req: string, code: string, msg: string) => wrap(req, `  <error code="${code}">${xmlEscape(msg)}</error>`);

const header = (a: ScholarlyArticle) =>
  `    <header>
      <identifier>${oaiIdentifier(a.id)}</identifier>
      <datestamp>${a.updatedAt.toISOString().replace(/\.\d{3}Z$/, "Z")}</datestamp>
${a.institution ? `      <setSpec>${xmlEscape(a.institution.slug)}</setSpec>\n` : ""}    </header>`;

const record = (a: ScholarlyArticle) => `  <record>
${header(a)}
    <metadata>
${dublinCoreXml(a)}    </metadata>
  </record>`;

async function handle(params: URLSearchParams): Promise<Response> {
  const verb = params.get("verb") ?? "";
  const args = Object.fromEntries([...params.entries()].filter(([k]) => k !== "verb"));
  const req = `<request${VERBS.includes(verb) ? ` verb="${verb}"` : ""}${Object.entries(args)
    .map(([k, v]) => ` ${/^[a-zA-Z]+$/.test(k) ? k : "x"}="${xmlEscape(v.slice(0, 300))}"`)
    .join("")}>${base()}</request>`;
  const plainReq = `<request>${base()}</request>`;
  if (!VERBS.includes(verb)) return error(plainReq, "badVerb", "Unknown or missing verb.");

  const allowed: Record<string, string[]> = {
    Identify: [],
    ListMetadataFormats: ["identifier"],
    ListSets: ["resumptionToken"],
    ListIdentifiers: ["metadataPrefix", "from", "until", "set", "resumptionToken"],
    ListRecords: ["metadataPrefix", "from", "until", "set", "resumptionToken"],
    GetRecord: ["identifier", "metadataPrefix"],
  };
  if (Object.keys(args).some((k) => !allowed[verb].includes(k))) return error(plainReq, "badArgument", "Illegal argument for this verb.");

  if (verb === "Identify") {
    const earliest = await prisma.article.findFirst({ where: { status: "published", institutionId: { not: null } }, orderBy: { updatedAt: "asc" }, select: { updatedAt: true } });
    return wrap(
      req,
      `  <Identify>
    <repositoryName>MYHitch Lens Academic</repositoryName>
    <baseURL>${base()}</baseURL>
    <protocolVersion>2.0</protocolVersion>
    <adminEmail>${xmlEscape(process.env.OAI_ADMIN_EMAIL || "lens@myhitch.com.au")}</adminEmail>
    <earliestDatestamp>${(earliest?.updatedAt ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z")}</earliestDatestamp>
    <deletedRecord>no</deletedRecord>
    <granularity>YYYY-MM-DDThh:mm:ssZ</granularity>
  </Identify>`,
    );
  }

  if (verb === "ListMetadataFormats") {
    if (args.identifier) {
      const id = articleIdFromOai(args.identifier);
      const found = id ? (await scholarlyArticles({ publicOnly: true, take: 1, ids: [id] })).items[0] : null;
      if (!found) return error(req, "idDoesNotExist", "No such record.");
    }
    return wrap(
      req,
      `  <ListMetadataFormats>
    <metadataFormat>
      <metadataPrefix>oai_dc</metadataPrefix>
      <schema>http://www.openarchives.org/OAI/2.0/oai_dc.xsd</schema>
      <metadataNamespace>http://www.openarchives.org/OAI/2.0/oai_dc/</metadataNamespace>
    </metadataFormat>
  </ListMetadataFormats>`,
    );
  }

  if (verb === "ListSets") {
    if (args.resumptionToken) return error(req, "badResumptionToken", "This list has no further pages.");
    const sets = await prisma.institution.findMany({
      where: { articles: { some: { status: "published", academicOnly: false } } },
      orderBy: { name: "asc" },
      select: { slug: true, name: true },
    });
    return wrap(req, `  <ListSets>\n${sets.map((s) => `    <set><setSpec>${xmlEscape(s.slug)}</setSpec><setName>${xmlEscape(s.name)}</setName></set>`).join("\n")}\n  </ListSets>`);
  }

  if (verb === "GetRecord") {
    if (!args.identifier || !args.metadataPrefix) return error(req, "badArgument", "identifier and metadataPrefix are required.");
    if (args.metadataPrefix !== "oai_dc") return error(req, "cannotDisseminateFormat", "Only oai_dc is offered.");
    const id = articleIdFromOai(args.identifier);
    const found = id ? (await scholarlyArticles({ publicOnly: true, take: 1, ids: [id] })).items[0] : null;
    if (!found) return error(req, "idDoesNotExist", "No such record.");
    return wrap(req, `  <GetRecord>\n${record(found)}\n  </GetRecord>`);
  }

  // ListIdentifiers / ListRecords
  let state: { offset: number; set: string; from: string; until: string };
  if (args.resumptionToken) {
    if (Object.keys(args).length > 1) return error(req, "badArgument", "resumptionToken is exclusive.");
    const t = decodeToken(args.resumptionToken);
    if (!t) return error(req, "badResumptionToken", "The resumption token is not valid.");
    state = t;
  } else {
    if (args.metadataPrefix !== "oai_dc") return error(req, args.metadataPrefix ? "cannotDisseminateFormat" : "badArgument", "metadataPrefix=oai_dc is required.");
    state = { offset: 0, set: args.set ?? "", from: args.from ?? "", until: args.until ?? "" };
  }
  const from = state.from ? parseOaiDate(state.from, false) : null;
  const until = state.until ? parseOaiDate(state.until, true) : null;
  if ((state.from && !from) || (state.until && !until)) return error(req, "badArgument", "from and until must be YYYY-MM-DD or YYYY-MM-DDThh:mm:ssZ.");
  if (state.from && state.until && state.from.length !== state.until.length) return error(req, "badArgument", "from and until must have the same granularity.");
  if (from && until && from > until) return error(req, "badArgument", "from is after until.");

  const { items, total } = await scholarlyArticles({ publicOnly: true, institutionSlug: state.set || null, from, until, skip: state.offset, take: PAGE });
  if (!items.length) return error(req, "noRecordsMatch", "No records match.");
  const next = state.offset + items.length;
  const token =
    next < total
      ? `  <resumptionToken completeListSize="${total}" cursor="${state.offset}">${encodeToken({ ...state, offset: next })}</resumptionToken>`
      : state.offset > 0
        ? `  <resumptionToken completeListSize="${total}" cursor="${state.offset}"/>`
        : "";
  const list = verb === "ListRecords" ? items.map(record).join("\n") : items.map((a) => header(a).replace(/^ {4}/gm, "  ")).join("\n");
  return wrap(req, `  <${verb}>\n${list}\n${token}\n  </${verb}>`);
}

export async function GET(request: Request) {
  return handle(new URL(request.url).searchParams);
}

/** OAI-PMH also allows POST with a form body. */
export async function POST(request: Request) {
  const body = await request.text().catch(() => "");
  return handle(new URLSearchParams(body.slice(0, 4000)));
}
