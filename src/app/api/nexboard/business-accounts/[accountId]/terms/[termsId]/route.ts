import { NextResponse } from "next/server";
import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { termsById } from "@/lib/businessTerms";

export const dynamic = "force-dynamic";

/** What happened to one terms request (contract account_terms_v1). 404 when Lens does not know it for this account. */
export async function GET(request: Request, { params }: { params: Promise<{ accountId: string; termsId: string }> }) {
  return nexboardGet(request, "business-accounts/{accountId}/terms/{termsId}", async () => {
    const { accountId, termsId } = await params;
    const data = await termsById(accountId, termsId);
    if (!data) return NextResponse.json({ error: "Lens does not know these terms." }, { status: 404 });
    return okJson("account_terms_v1", data, { platform: "lens" });
  });
}
