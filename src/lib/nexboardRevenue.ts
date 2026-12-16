import "server-only";

import { prisma } from "@/lib/prisma";
import { eventRows, invoiceRows, ledgerRows, paymentRows, subscriptionRows, type EventIn, type Tx } from "@/lib/nexboardRevenueRules";

/**
 * Loads what Lens records for NexBoard's revenue endpoints (nexboardRevenueRules.ts says how each row is made). Read
 * only. Never selects a Stripe id, a name or an email.
 */

// ponytail: whole tables read and paged in memory; move the paging into SQL when they reach tens of thousands of rows.

/** Every movement of money Lens records: sponsorships and sales, paid academic invoices, paid plan invoices. */
export async function loadTransactions(): Promise<Tx[]> {
  const [ledger, invoices, payments] = await Promise.all([
    prisma.revenueLedger.findMany({ where: { type: { in: ["sponsorship", "report_sale"] } }, select: { id: true, type: true, gross: true, feeApplied: true, currency: true, articleId: true, createdAt: true } }),
    prisma.institutionInvoice.findMany({ where: { status: "paid" }, select: { id: true, amountCents: true, currency: true, paidAt: true, updatedAt: true, institutionId: true, institution: { select: { plan: true } } } }),
    prisma.subscriptionPayment.findMany(),
  ]);
  return [
    ...ledgerRows(ledger.map((r) => ({ ...r, gross: r.gross.toString(), feeApplied: r.feeApplied.toString() }))),
    // ponytail: an invoice does not record its plan, so the institution's plan now stands in for it
    ...invoiceRows(invoices.map((i) => ({ ...i, plan: i.institution.plan }))),
    ...paymentRows(payments),
  ];
}

const events = () => prisma.subscriptionEvent.findMany() as Promise<EventIn[]>;

export async function loadSubscriptions() {
  const [subs, history] = await Promise.all([
    prisma.subscription.findMany({ select: { id: true, userId: true, plan: true, interval: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, extraSeats: true, updatedAt: true } }),
    events(),
  ]);
  return subscriptionRows(subs, history);
}

export async function loadSubscriptionEvents() {
  return eventRows(await events());
}
