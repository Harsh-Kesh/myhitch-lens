import { badRequest, nexboardGet, nexboardPost, okJson, statusJson } from "@/lib/nexboardApi";
import { attachInstitution, consortiumReport, deleteConsortium, detachInstitution, renameConsortium } from "@/lib/consortiums";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** The consortium's shared report: counts per member institution and totals. */
export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardGet(request, "academic consortium", async () => {
    const report = await consortiumReport(id.slice(0, 100));
    return report ? okJson("lens_academic_consortium_v1", report, { platform: "lens" }) : statusJson({ error: "No such consortium." }, 404);
  });
}

/**
 * Change the consortium. Body { action: "attach" | "detach", institutionId } or { action: "rename", name } or
 * { action: "delete" } (its institutions stay, ungrouped). Answers with the report (or { deleted: true }).
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id: rawId } = await params;
  const id = rawId.slice(0, 100);
  return nexboardPost(request, "academic consortium (update)", async (body) => {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const institutionId = typeof b.institutionId === "string" ? b.institutionId.slice(0, 100) : "";
    let r;
    switch (b.action) {
      case "attach":
      case "detach":
        if (!institutionId) return badRequest("institutionId is required.");
        r = b.action === "attach" ? await attachInstitution(id, institutionId) : await detachInstitution(id, institutionId);
        break;
      case "rename":
        r = await renameConsortium(id, typeof b.name === "string" ? b.name : "");
        break;
      case "delete":
        r = await deleteConsortium(id);
        if (r.ok) return okJson("lens_academic_consortium_v1", { id, deleted: true }, { platform: "lens" });
        break;
      default:
        return badRequest('action must be "attach", "detach", "rename" or "delete".');
    }
    if (!r.ok) return statusJson({ error: r.error }, r.status);
    return okJson("lens_academic_consortium_v1", await consortiumReport(id), { platform: "lens" });
  });
}
