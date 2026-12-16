import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { TICKET_BODY_MAX, answerFromNexboard, ticketForNexboard } from "@/lib/institutionSupport";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardGet(request, "academic ticket", async () => {
    const t = await ticketForNexboard(id.slice(0, 100));
    return t ? okJson("lens_academic_ticket_v1", t, { platform: "lens" }) : statusJson({ error: "Ticket not found." }, 404);
  });
}

/**
 * MYHitch staff reply to a ticket and/or close it. Body { "message"?: string, "staffName": string, "close"?: boolean }.
 * A reply marks it answered; close: true closes it. The institution's owners and admins are told in Lens.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardPost(request, "academic ticket (reply)", async (raw) => {
    const problems: string[] = [];
    const b = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
    for (const k of Object.keys(b)) if (!["message", "staffName", "close"].includes(k)) problems.push(`"${k}" is not a field this endpoint takes.`);
    const message = b.message === undefined || b.message === null ? null : typeof b.message === "string" ? b.message.trim() : undefined;
    if (message === undefined || (message !== null && (message.length < 2 || message.length > TICKET_BODY_MAX))) problems.push(`message must be 2 to ${TICKET_BODY_MAX} characters.`);
    const staffName = typeof b.staffName === "string" ? b.staffName.trim() : "";
    if (staffName.length < 2 || staffName.length > 80) problems.push("staffName must be 2 to 80 characters (shown to the institution).");
    if (b.close !== undefined && typeof b.close !== "boolean") problems.push("close must be true or false.");
    if (!message && b.close !== true) problems.push("Send a message, or close: true.");
    if (problems.length) return problemsJson("The reply has problems.", problems);
    const r = await answerFromNexboard(id.slice(0, 100), { message: message ?? null, staffName, close: b.close === true });
    return r.ok ? okJson("lens_academic_ticket_v1", r.ticket, { platform: "lens" }) : statusJson({ error: r.error }, r.status);
  });
}
