import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { parseTemplateDocument } from "@/lib/templateDocument";
import { receiveTemplate, templatesForNexboard, templatesFromNexboard } from "@/lib/templates";

export const dynamic = "force-dynamic";

/** Every article template Lens holds from MYHitch NexBoard (contract 13zz11, Part 1). */
export async function GET(request: Request) {
  return nexboardGet(request, "templates", async () => {
    const rows = await templatesForNexboard();
    return okJson("lens_templates_v1", rows, { platform: "lens", meta: { fromNexboard: templatesFromNexboard() } });
  });
}

/** One signed-off template document. 201 stored, 200 a repeat, 409 a conflicting version, 400 with every broken rule. */
export async function POST(request: Request) {
  return nexboardPost(request, "templates (send)", async (body) => {
    const parsed = parseTemplateDocument(body);
    if (!parsed.ok) return problemsJson("The template breaks the rules.", parsed.problems);
    const result = await receiveTemplate(parsed.value);
    return statusJson(result.body, result.status);
  });
}
