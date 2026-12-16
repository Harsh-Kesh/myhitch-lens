import { badRequest, nexboardGet, nexboardPost, okJson } from "@/lib/nexboardApi";
import { parseDocument } from "@/lib/legalDocRules";
import { listDocuments, storeDocument } from "@/lib/legalDocs";

export const dynamic = "force-dynamic";

/**
 * Legal documents from MYHitch NexBoard (NexBoard plan 13zz16; standard "Legal documents and legal matters").
 * POST: one approved version (contract legal_document_v1). A refusal is a 200 with status "refused"; 400 only for a
 * body that is not a document, or a sendId used before for another document. GET: what Lens holds (legal_documents_v1).
 */
export async function POST(request: Request) {
  return nexboardPost(request, "legal/documents (send)", async (body) => {
    const parsed = parseDocument(body);
    if ("error" in parsed) return badRequest(parsed.error);
    if ("refusal" in parsed) return okJson("legal_document_v1", { ...parsed.head, status: "refused", pageUrl: null, refusal: parsed.refusal }, { platform: "lens" });
    const stored = await storeDocument(parsed.row);
    if ("sendIdTaken" in stored) return badRequest(`sendId ${parsed.row.sendId} was already used for another document. Use a new one.`);
    return okJson("legal_document_v1", stored.data, { platform: "lens" });
  });
}

export async function GET(request: Request) {
  return nexboardGet(request, "legal/documents", async () => {
    const data = await listDocuments();
    return okJson("legal_documents_v1", data, { platform: "lens", meta: { total: data.documents.length } });
  });
}
