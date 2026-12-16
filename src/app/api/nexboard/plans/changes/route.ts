import { badRequest, nexboardPost, okJson, problemsJson } from "@/lib/nexboardApi";
import { parsePlanChange, parseStandardChange } from "@/lib/academicPlanRules";
import { applyPlanChange, applyStandardChange } from "@/lib/academicPlans";

export const dynamic = "force-dynamic";

/**
 * NexBoard sends a plan change here once its Finance, Legal and Director review approved it. Two bodies:
 *
 * - The standard's plan_change_v1 (NexBoard plan 13zz40): { changeId, itemId, action, changes, effectiveFrom,
 *   existingCustomers }. A refusal is a 200 with status "refused"; 400 only for a body that is not a change, or a
 *   changeId used before for a different change. GET plans/changes/{changeId} reads it back.
 * - NexBoard's older Lens body (plan 13zz18), told apart by its "kind": { changeId, itemId: "academic:<plan>",
 *   kind: "price"|"rename"|"describe"|"features"|"retire", proposed }. Answered as before: contract plans_change_v1,
 *   the same changeId twice applies once (repeated: true), a refusal is a 400 with the reasons, and "check": true
 *   only checks.
 */
export async function POST(request: Request) {
  return nexboardPost(request, "plans (change)", async (body) => {
    const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (b && typeof b.kind === "string" && b.action === undefined && b.changes === undefined) {
      const parsed = parsePlanChange(body);
      if (!parsed.ok) return problemsJson("Lens can't make this change.", parsed.problems);
      if (b.check === true) return okJson("plans_change_v1", { checked: true }, { platform: "lens" });
      const res = await applyPlanChange(parsed.value, body);
      return okJson("plans_change_v1", { version: res.version, repeated: res.repeated }, { platform: "lens" });
    }
    const parsed = parseStandardChange(body);
    if (!parsed.ok) return badRequest(parsed.error);
    const data = await applyStandardChange(parsed.value);
    if (data === "conflict") return badRequest(`changeId ${parsed.value.changeId} was already used for a different change. Use a new changeId.`);
    return okJson("plan_change_v1", data, { platform: "lens" });
  });
}
