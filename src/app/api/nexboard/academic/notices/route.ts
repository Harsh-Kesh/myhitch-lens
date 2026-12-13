import { nexboardPost, okJson } from "@/lib/nexboardApi";
import { runNotices } from "@/lib/institutionNotices";

export const dynamic = "force-dynamic";

/**
 * Sends the routine notices that are due (renewals, the yearly re-check) to every active institution's owners and
 * admins. Safe to call often: each notice goes once per due date. NexBoard calls it daily. Body {}.
 */
export async function POST(request: Request) {
  return nexboardPost(request, "academic notices", async () => {
    const r = await runNotices(null);
    return okJson("lens_academic_notices_v1", r, { platform: "lens" });
  });
}
