import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { setTemplateStatus } from "@/lib/templates";

/**
 * Takes a template off the picker ("retired") or puts it back at its newest version ("live"). Body { "status" }.
 * Articles that use a retired template keep their look, and their drafts can still be edited and submitted.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "templates (status)", async (body) => {
    const status = (body as { status?: unknown } | null)?.status;
    if (status !== "live" && status !== "retired") return problemsJson("The status is not valid.", ['status must be "live" or "retired".']);
    const result = await setTemplateStatus(id, status);
    return result ? statusJson(result, 200) : statusJson({ error: "Template not found." }, 404);
  });
}
