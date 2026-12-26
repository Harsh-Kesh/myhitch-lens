import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { markSubscriptionEnded, recordChargeRefunds, recordInstitutionInvoiceCharge, recordSubscriptionPayment, syncSubscription } from "@/lib/billing";
import { syncInstitutionInvoice } from "@/lib/institutionBilling";
import { handleOrderCheckout } from "@/lib/publicationOrders";
import { getBillingStripe } from "@/lib/stripe";

/**
 * Stripe webhook for Lens plan subscriptions (Lens's own Stripe account).
 *
 * It keeps our Subscription row in step with Stripe for everything that happens
 * after checkout: renewals, plan changes and cancellations made in the billing
 * portal, failed payments. Every handler re-reads the subscription from Stripe
 * and writes its CURRENT state, so redelivered or out-of-order events are safe.
 *
 * It also keeps what NexBoard's revenue ledger needs: each paid invoice with Stripe's fee (invoice.paid), and each
 * refund (charge.refunded, charge.refund.updated: both must be ticked on this endpoint in Stripe's dashboard).
 *
 * Verified by Stripe's signature over the raw body, with this endpoint's own
 * signing secret (STRIPE_BILLING_WEBHOOK_SECRET), not by a login.
 */
export async function POST(request: Request) {
  const stripe = getBillingStripe();
  const secret = process.env.STRIPE_BILLING_WEBHOOK_SECRET;
  const signature = request.headers.get("stripe-signature");
  if (!stripe || !secret) return NextResponse.json({ error: "not_configured" }, { status: 501 });
  if (!signature) return NextResponse.json({ error: "missing_signature" }, { status: 400 });

  const raw = await request.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, signature, secret);
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      // Pay per publication: a one-time Checkout for an article or an ad (lib/publicationOrders.ts).
      case "checkout.session.async_payment_succeeded": {
        await handleOrderCheckout(event.data.object as Stripe.Checkout.Session);
        break;
      }
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (await handleOrderCheckout(session)) break;
        if (session.mode === "subscription" && session.subscription) {
          const id = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
          await syncSubscription(await stripe.subscriptions.retrieve(id));
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        await syncSubscription(await stripe.subscriptions.retrieve(sub.id));
        break;
      }
      case "customer.subscription.deleted": {
        await markSubscriptionEnded(event.data.object as Stripe.Subscription);
        break;
      }
      // Lens Academic institution invoices (lib/institutionBilling.ts) carry their own metadata; no subscription.
      case "invoice.finalized":
      case "invoice.sent":
      case "invoice.voided":
      case "invoice.marked_uncollectible": {
        await syncInstitutionInvoice(event.data.object as Stripe.Invoice);
        break;
      }
      case "invoice.payment_failed":
      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        if (await syncInstitutionInvoice(invoice)) {
          if (event.type === "invoice.paid") await recordInstitutionInvoiceCharge(stripe, invoice);
          break;
        }
        const ref = invoiceSubscriptionRef(invoice);
        if (ref) {
          const id = typeof ref === "string" ? ref : ref.id;
          await syncSubscription(await stripe.subscriptions.retrieve(id));
          if (event.type === "invoice.paid") await recordSubscriptionPayment(invoice, id, stripe);
        }
        break;
      }
      case "charge.refunded": {
        await recordChargeRefunds(stripe, event.data.object as Stripe.Charge);
        break;
      }
      case "charge.refund.updated": {
        // a refund that was pending went through (or failed): read the charge's refunds again
        const refund = event.data.object as Stripe.Refund;
        const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
        if (chargeId) await recordChargeRefunds(stripe, await stripe.charges.retrieve(chargeId));
        break;
      }
      default:
        break; // other events are not needed
    }
  } catch (error) {
    // A transient failure (database, Stripe) must be retried: respond 500.
    console.error("[billing-webhook] handler failed", {
      type: event.type,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "handler_failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

type SubRef = string | { id: string } | null | undefined;

/**
 * The subscription an invoice bills. Newer Stripe API versions keep it under parent.subscription_details; older ones
 * had it at the top level. Read both, so the webhook works whichever version the account sends.
 */
function invoiceSubscriptionRef(invoice: Stripe.Invoice): SubRef {
  const loose = invoice as unknown as { subscription?: SubRef; parent?: { subscription_details?: { subscription?: SubRef } | null } | null };
  return loose.parent?.subscription_details?.subscription ?? loose.subscription ?? null;
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
