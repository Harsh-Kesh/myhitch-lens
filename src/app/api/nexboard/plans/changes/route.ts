import { nexboardPost, okJson, problemsJson } from "@/lib/nexboardApi";
import { parsePlanChange } from "@/lib/academicPlanRules";
import { applyPlanChange } from "@/lib/academicPlans";

export const dynamic = "force-dynamic";

/**
 * NexBoard sends a plan change here once its Finance, Legal and Director review approved it (NexBoard plan 13zz18).
 * Body { changeId, itemId: "academic:<plan>", kind: "price"|"rename"|"describe"|"features"|"retire", proposed }.
 * The same changeId twice applies once (repeated: true). A change Lens can't make is refused with the reasons (400).
 * With "check": true nothing is applied: NexBoard asks when the change is proposed, so a reviewer never approves one Lens would refuse.
 */
export async function POST(request: Request) {
  return nexboardPost(request, "plans (change)", async (body) => {
    const parsed = parsePlanChange(body);
    if (!parsed.ok) return problemsJson("Lens can't make this change.", parsed.problems);
    if ((body as { check?: unknown }).check === true) return okJson("plans_change_v1", { checked: true }, { platform: "lens" });
    const res = await applyPlanChange(parsed.value, body);
    return okJson("plans_change_v1", { version: res.version, repeated: res.repeated }, { platform: "lens" });
  });
}
