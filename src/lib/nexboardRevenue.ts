import "server-only";

import { lensPrices } from "@/lib/lensPrices";
import { prisma } from "@/lib/prisma";
import { eventRows, invoiceRows, ledgerRows, orderRows, paymentRows, refundRows, subscriptionRows, type EventIn, type Tx } from "@/lib/nexboardRevenueRules";

/**
 * Loads what Lens records for NexBoard's revenue endpoints (nexboardRevenueRules.ts says how each row is made). Read
 * only. Never sends a Stripe id, a name or an email.
 */

// ponytail: whole tables read and paged in memory; move the paging into SQL when they reach tens of thousands of rows.

/** Every movement of money Lens records: sponsorships and sales, paid academic invoices, paid plan invoices, paid articles and advertisements, and their refunds. */
export async function loadTransactions(): Promise<Tx[]> {
  const [ledger, invoices, payments, refunds, orders] = await Promise.all([
    prisma.revenueLedger.findMany({ where: { type: { in: ["sponsorship", "report_sale"] } }, select: { id: true, type: true, gross: true, feeApplied: true, currency: true, articleId: true, createdAt: true } }),
    prisma.institutionInvoice.findMany({ where: { status: "paid" }, select: { id: true, amountCents: true, currency: true, paidAt: true, updatedAt: true, institutionId: true, processingCents: true, institution: { select: { plan: true } } } }),
    prisma.subscriptionPayment.findMany(),
    prisma.paymentRefund.findMany(),
    prisma.publicationOrder.findMany({ where: { paidAt: { not: null }, status: { in: ["paid", "refunded"] } }, select: { id: true, sku: true, amountCents: true, currency: true, provider: true, articleId: true, adBookingId: true, paidAt: true } }),
  ]);
  const sales = [
    ...ledgerRows(ledger.map((r) => ({ ...r, gross: r.gross.toString(), feeApplied: r.feeApplied.toString() }))),
    // ponytail: an invoice does not record its plan, so the institution's plan now stands in for it
    ...invoiceRows(invoices.map((i) => ({ ...i, plan: i.institution.plan }))),
    ...paymentRows(payments),
    ...orderRows(orders),
  ];
  return [...sales, ...refundRows(refunds, sales)];
}

const events = () => prisma.subscriptionEvent.findMany() as Promise<EventIn[]>;
// Stripe ids are read only to tell which price a subscription is billed under; they are never sent.
const subs = () =>
  prisma.subscription.findMany({
    select: { id: true, userId: true, plan: true, interval: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, extraSeats: true, updatedAt: true, stripeSubscriptionId: true, stripePriceId: true, portalPlanKey: true },
  });

export async function loadSubscriptions() {
  const [rows, history, prices] = await Promise.all([subs(), events(), lensPrices()]);
  return subscriptionRows(rows, history, prices);
}

export async function loadSubscriptionEvents() {
  const [history, rows, prices] = await Promise.all([events(), subs(), lensPrices()]);
  return eventRows(history, prices, rows);
}
