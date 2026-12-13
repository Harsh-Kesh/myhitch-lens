import { nexboardGet, okJson } from "@/lib/nexboardApi";
import { institutionHealth } from "@/lib/nexboardInstitutions";

export const dynamic = "force-dynamic";

/**
 * The health view (plan rule 6): every institution that isn't revoked, with flags for the ones that need attention
 * (owner_not_accepted, no_verified_domain, inactive, failing_checks, quota_near_limit, renewal_due, recheck_due,
 * open_tickets, ready_for_trusted). Flagged institutions come first.
 */
export async function GET(request: Request) {
  return nexboardGet(request, "academic health", async () => {
    const rows = await institutionHealth();
    return okJson("lens_academic_health_v1", rows, {
      platform: "lens",
      meta: { count: rows.length, flagged: rows.filter((r) => r.flags.length > 0).length },
    });
  });
}
