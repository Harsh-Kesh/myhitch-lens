import { NextResponse } from "next/server";

import { handlePortalSubscriptionEvent, type PortalCallbackEvent } from "@/lib/portalBilling";
import { verifyPortalCallbackSignature } from "@/lib/portalPayments";

/**
 * Portal -> Lens callback for plan subscriptions. The Portal owns the Stripe platform and receives Stripe's
 * webhooks; when something happens to a Lens subscription it POSTs the result here, signed with
 * PORTAL_PAYMENTS_CALLBACK_SECRET:
 *
 *   X-Portal-Timestamp: <unix seconds>
 *   X-Portal-Signature: sha256=<hex HMAC-SHA256(secret, `${timestamp}.${rawBody}`)>
 *
 * The signature is the only authentication (no cookie, no login), and the RAW body is verified before it is
 * parsed. A timestamp more than 5 minutes off is refused, so a captured request can't be replayed later.
 *
 * Answering 2xx means "done". A transient failure (the database, the Portal) answers 5xx (503, never 502/504: the
 * proxy in front of the apps replaces those with its own page) so the Portal, and Stripe behind it, retry; every
 * handler is idempotent because it re-reads the subscription and writes its current state.
 */
export async function POST(request: Request) {
  const secret = process.env.PORTAL_PAYMENTS_CALLBACK_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const rawBody = await request.text();
  const check = verifyPortalCallbackSignature(
    secret,
    rawBody,
    request.headers.get("x-portal-timestamp"),
    request.headers.get("x-portal-signature"),
  );
  if (!check.ok) {
    console.error("[portal callback] signature verification failed", { reason: check.reason });
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  let event: PortalCallbackEvent;
  try {
    event = JSON.parse(rawBody) as PortalCallbackEvent;
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  try {
    const result = await handlePortalSubscriptionEvent(event);
    console.info("[portal callback] processed", { id: event.id, type: event.type, result });
    return NextResponse.json({ received: true, result });
  } catch (error) {
    console.error("[portal callback] handler failed", {
      id: event.id,
      type: event.type,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "handler_failed" }, { status: 503 });
  }
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
