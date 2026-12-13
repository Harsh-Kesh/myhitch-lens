import { nexboardPost, statusJson } from "@/lib/nexboardApi";
import { crossrefConfigured, registerDoi } from "@/lib/scholarlyRecords";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Register a DOI for a published Lens Academic article. Body { deposit?: boolean = false }.
 * deposit false: answers with the DOI and the Crossref XML that would be sent (a dry run; nothing is saved).
 * deposit true: sends it to Crossref and saves the DOI on the article; 501 (with the XML) until Crossref is set up.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardPost(request, "academic article doi", async (body) => {
    const deposit = !!(body && typeof body === "object" && (body as { deposit?: unknown }).deposit === true);
    const r = await registerDoi(id.slice(0, 100), deposit);
    const asOf = new Date().toISOString();
    if (!r.ok) return statusJson({ error: r.error, crossrefConfigured: crossrefConfigured(), ...(r.xml ? { xml: r.xml } : {}) }, r.status);
    return statusJson(
      { contract: "lens_academic_doi_v1", platform: "lens", asOf, data: { articleId: id, doi: r.doi, deposited: r.deposited, crossrefConfigured: crossrefConfigured(), xml: r.xml } },
      r.deposited ? 201 : 200,
    );
  });
}
