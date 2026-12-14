import { NextResponse, type NextRequest } from "next/server";

import { institutionDetail } from "@/lib/ror";
import { searchAustralianInstitutions } from "@/lib/rorApi";

/**
 * GET /api/academic/institutions?q=mona&type=university: Australian institutions from ROR for the Lens Academic request
 * form (open to visitors who are not signed in, like the form). Answers { items: [{ id, name, detail, website, domain }] }.
 */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 120);
  const type = (request.nextUrl.searchParams.get("type") ?? "university").slice(0, 40);
  try {
    const found = await searchAustralianInstitutions(q, type);
    const items = found.map((i) => ({
      id: i.id,
      name: i.name,
      acronym: i.acronym,
      detail: institutionDetail(i),
      website: i.website,
      domain: i.domains[0] ?? null,
    }));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (e) {
    console.error("ROR institution search failed", e);
    return NextResponse.json({ items: [], error: "The institution list isn't answering just now. Try again in a minute." }, { status: 502 });
  }
}
