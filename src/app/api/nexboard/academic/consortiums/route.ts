import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { consortiumReport, createConsortium, listConsortiums, parseConsortiumInput } from "@/lib/consortiums";

export const dynamic = "force-dynamic";

/** Lens Academic consortiums, by name, with how many institutions each has. */
export async function GET(request: Request) {
  return nexboardGet(request, "academic consortiums", async () => {
    const rows = await listConsortiums();
    return okJson("lens_academic_consortiums_v1", rows, { platform: "lens", meta: { count: rows.length } });
  });
}

/** Create a consortium. Body { name, slug? }. 201 with its report (no institutions yet); 409 when the slug is taken. */
export async function POST(request: Request) {
  return nexboardPost(request, "academic consortium (create)", async (body) => {
    const parsed = parseConsortiumInput(body);
    if (!parsed.ok) return problemsJson("The consortium has problems.", parsed.problems);
    const r = await createConsortium(parsed.value);
    if (!r.ok) return statusJson({ error: r.error }, r.status);
    return statusJson({ contract: "lens_academic_consortium_v1", platform: "lens", asOf: new Date().toISOString(), data: await consortiumReport(r.id) }, 201);
  });
}
