import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { institutionDetailForNexboard, parseInstitutionUpdate, updateInstitution } from "@/lib/nexboardInstitutions";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One institution in detail: members by role, departments, usage against the plan, checks, trust, invoices, recent articles. */
export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardGet(request, "academic institution", async () => {
    const data = await institutionDetailForNexboard(id.slice(0, 100));
    if (!data) return statusJson({ error: "Institution not found." }, 404);
    return okJson("lens_academic_institution_v1", data, { platform: "lens" });
  });
}

/**
 * MYHitch staff change an institution. Body: any of
 * { status: "active"|"suspended"|"revoked", note, trustLevel: "new"|"trusted"|"partner",
 *   plan: "pilot"|"department"|"institution"|"consortium", planEndsAt: "YYYY-MM-DD", recheckDone: true, ssoConnection }.
 * Suspending or revoking needs a note. Owners and admins are told in Lens. Every problem is listed; nothing is saved then.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardPost(request, "academic institution (update)", async (body) => {
    const parsed = parseInstitutionUpdate(body);
    if (!parsed.ok) return problemsJson("The update has problems.", parsed.problems);
    const res = await updateInstitution(id.slice(0, 100), parsed.value);
    if (!res.ok) return statusJson({ error: res.error }, res.status);
    await recordStaffAction(NEXBOARD_ACTOR, "nexboard.institution_update", { type: "institution", id: id.slice(0, 100) }, JSON.stringify(parsed.value).slice(0, 500));
    const data = await institutionDetailForNexboard(id.slice(0, 100));
    return okJson("lens_academic_institution_v1", data, { platform: "lens" });
  });
}
