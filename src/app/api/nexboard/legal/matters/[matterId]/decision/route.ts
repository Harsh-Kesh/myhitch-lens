import { NextResponse } from "next/server";
import { badRequest, nexboardPost, okJson } from "@/lib/nexboardApi";
import { parseDecision } from "@/lib/legalMatterRules";
import { decide } from "@/lib/legalMatters";

export const dynamic = "force-dynamic";

/**
 * MYHitch Legal's decision on one matter (contract legal_decision_v1). Carried out once per decisionId; a refusal is a
 * 200 with status "refused"; 404 when Lens does not know the matter. Lens's editors see it in the staff activity log.
 */
export async function POST(request: Request, { params }: { params: Promise<{ matterId: string }> }) {
  return nexboardPost(request, "legal/matters/{matterId}/decision", async (body) => {
    const parsed = parseDecision(body);
    if (!parsed.ok) return badRequest(parsed.error);
    const data = await decide((await params).matterId, parsed.value);
    if (data === null) return NextResponse.json({ error: "There is no such matter." }, { status: 404 });
    if (data === "conflict") return badRequest(`Decision ${parsed.value.decisionId} was already sent for something else. Use a new decisionId.`);
    return okJson("legal_decision_v1", data, { platform: "lens" });
  });
}
