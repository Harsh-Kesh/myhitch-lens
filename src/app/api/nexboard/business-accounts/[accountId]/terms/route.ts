import { badRequest, nexboardPost, okJson } from "@/lib/nexboardApi";
import { storeTerms } from "@/lib/businessTerms";
import { parseTerms } from "@/lib/businessTermsRules";

export const dynamic = "force-dynamic";

/**
 * One business's own terms, reviewed by Finance and Legal and approved by a Director in NexBoard (contract
 * account_terms_v1): stored, then applied now or at effectiveFrom. A refusal is a 200 with status "refused"; 400 only
 * for a body that is not terms, or a termsId used before for different terms. The same terms again change nothing.
 */
export async function POST(request: Request, { params }: { params: Promise<{ accountId: string }> }) {
  return nexboardPost(request, "business-accounts/{accountId}/terms", async (body) => {
    const accountId = (await params).accountId.slice(0, 100);
    const parsed = parseTerms(body, accountId, new Date());
    if ("error" in parsed) return badRequest(parsed.error);
    const data = await storeTerms(parsed);
    if (data === "conflict") return badRequest(`termsId ${parsed.termsId} was already used for different terms. Use a new termsId.`);
    return okJson("account_terms_v1", data, { platform: "lens" });
  });
}
