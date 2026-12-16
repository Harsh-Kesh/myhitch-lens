import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { roleCan } from "@/lib/institutionRules";
import { resolveMembership } from "@/lib/institutions";
import { dublinCoreXml, oaiIdentifier } from "@/lib/scholarly";
import { scholarlyArticles } from "@/lib/scholarlyRecords";

export const dynamic = "force-dynamic";

const MAX = 5000;

/**
 * Every published article of the institution, academic-only ones included, as Dublin Core (?format=xml, the default)
 * or JSON (?format=json), for the university's own repository. Owners and admins, on every plan: the articles are
 * the university's scholarly output. Public articles can also be harvested over OAI-PMH at /api/oai.
 */
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const m = await resolveMembership(session.user.id);
  if (!m || !roleCan(m.role, "view_analytics")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "xml";
  const { items, total } = await scholarlyArticles({ institutionId: m.institution.id, publicOnly: false, take: MAX });
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `${m.institution.slug}-repository-${stamp}`;

  if (format === "json") {
    const body = JSON.stringify(
      {
        institution: { name: m.institution.name, slug: m.institution.slug },
        exportedAt: new Date().toISOString(),
        total,
        truncated: total > items.length,
        articles: items.map((a) => ({
          oaiIdentifier: oaiIdentifier(a.id),
          ...a,
          publishedAt: a.publishedAt.toISOString(),
          updatedAt: a.updatedAt.toISOString(),
        })),
      },
      null,
      2,
    );
    return new NextResponse(body, {
      headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}.json"`, "cache-control": "no-store" },
    });
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<records institution="${m.institution.slug}" exported="${new Date().toISOString()}" total="${total}">\n` +
    items.map((a) => `  <record identifier="${oaiIdentifier(a.id)}">\n${dublinCoreXml(a)}  </record>\n`).join("") +
    `</records>\n`;
  return new NextResponse(xml, {
    headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="${name}.xml"`, "cache-control": "no-store" },
  });
}
