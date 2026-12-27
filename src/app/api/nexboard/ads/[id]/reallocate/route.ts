import { nexboardPost, problemsJson, statusJson } from "@/lib/nexboardApi";
import { reallocateAdForNexboard } from "@/lib/nexboardPublishing";

/**
 * MYHitch NexBoard moves a paid advertisement that has no space to another issue (NexBoard plan 13zz74). Body
 * { "issueMonth": "YYYY-MM" }, one of the issues open for booking. 409 when that issue is full. Safe to repeat.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return nexboardPost(request, "ad (reallocate)", async (raw) => {
    const month = raw && typeof raw === "object" ? (raw as { issueMonth?: unknown }).issueMonth : undefined;
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return problemsJson("The move is not valid.", ['issueMonth must be a month written "YYYY-MM".']);
    const r = await reallocateAdForNexboard(id, month);
    return statusJson(r.body, r.status);
  });
}
