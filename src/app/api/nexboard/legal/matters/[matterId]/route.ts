import { NextResponse } from "next/server";
import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { matterById, matterDetail } from "@/lib/legalMatters";

export const dynamic = "force-dynamic";

/** One legal matter in full, for MYHitch Legal (contract legal_matter_v1). The one endpoint with personal details: the lawyer needs them. */
export async function GET(request: Request, { params }: { params: Promise<{ matterId: string }> }) {
  return nexboardGet(request, "legal/matters/{matterId}", async () => {
    const m = await matterById((await params).matterId);
    if (!m) return NextResponse.json({ error: "There is no such matter." }, { status: 404 });
    return okJson("legal_matter_v1", await matterDetail(m), { platform: "lens" });
  });
}
