import { NextResponse } from "next/server";
import { nexboardDenied, parseQueueCursor, REVIEW_QUEUE_MAX, reviewQueue } from "@/lib/nexboardReview";

export const dynamic = "force-dynamic";

/**
 * Published, public articles for MYHitch NexBoard's checks (plan 13zj), rejected ones included. NEXBOARD_API_KEY.
 * Optional `limit` (1-1000) and `cursor` (meta.nextCursor of the page before); `meta.capped` says more are left.
 */
export async function GET(request: Request) {
  const denied = nexboardDenied(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? undefined : Number(rawLimit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > REVIEW_QUEUE_MAX)) {
    return NextResponse.json({ error: `limit must be a whole number from 1 to ${REVIEW_QUEUE_MAX}.` }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  const cursor = parseQueueCursor(params.get("cursor"));
  if (cursor === "bad") return NextResponse.json({ error: "cursor is not one this endpoint gave out." }, { status: 400, headers: { "cache-control": "no-store" } });
  const page = await reviewQueue({ limit, cursor });
  return NextResponse.json(
    { data: page.items, meta: { count: page.items.length, capped: page.capped, nextCursor: page.nextCursor } },
    { headers: { "cache-control": "no-store" } },
  );
}
