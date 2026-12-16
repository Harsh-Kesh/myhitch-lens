import { NextResponse } from "next/server";
import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { planChangeById } from "@/lib/academicPlans";

export const dynamic = "force-dynamic";

/** What happened to one plan change (contract plan_change_v1). 404 when Lens does not know it: refused changes are not kept. */
export async function GET(request: Request, { params }: { params: Promise<{ changeId: string }> }) {
  return nexboardGet(request, "plans/changes/{changeId}", async () => {
    const data = await planChangeById((await params).changeId);
    if (!data) return NextResponse.json({ error: "Lens does not know this change." }, { status: 404 });
    return okJson("plan_change_v1", data, { platform: "lens" });
  });
}
