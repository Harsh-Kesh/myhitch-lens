import "server-only";

import type Stripe from "stripe";

import { prisma } from "@/lib/prisma";
import { getBillingStripe } from "@/lib/stripe";
import { institutionManagers } from "@/lib/institutions";

/**
 * Institution invoices (plan phase 4, "Stripe invoicing"). Prices are still for the team to decide, so NexBoard says
 * what to bill each time. With Lens's Stripe account set up (STRIPE_SECRET_KEY) the invoice is created and finalised in
 * Stripe and paid on Stripe's hosted page; Stripe emails it only when NexBoard asks to send it. Without Stripe the
 * invoice is kept as a draft record for MYHitch to bill by hand. Paid status comes back through the billing webhook.
 */

export interface InvoiceInput {
  description: string;
  amountCents: number;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
  daysUntilDue: number;
  send: boolean;
}

const CURRENCIES = new Set(["aud", "nzd", "usd", "gbp", "eur", "sgd", "cad"]);

/** fallback: the institution plan's price (NexBoard plan 13zz18), used when amountCents is left out. */
export function parseInvoiceInput(raw: unknown, fallback: { amountCents: number; currency: string } | null = null): { ok: true; value: InvoiceInput } | { ok: false; problems: string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, problems: ["The body must be a JSON object."] };
  const b = raw as Record<string, unknown>;
  const problems: string[] = [];
  const allowed = new Set(["description", "amountCents", "currency", "periodStart", "periodEnd", "daysUntilDue", "send"]);
  for (const k of Object.keys(b)) if (!allowed.has(k)) problems.push(`"${k}" is not a field this endpoint takes.`);
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length < 3 || description.length > 300) problems.push("description must be 3 to 300 characters.");
  const fromPlan = b.amountCents === undefined && fallback !== null;
  const amount = fromPlan ? fallback!.amountCents : b.amountCents;
  if (b.amountCents === undefined && !fallback) problems.push("amountCents is needed: the institution's plan has no price (set it in NexBoard's Commercial section).");
  else if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 100 || amount > 100_000_000) problems.push("amountCents must be a whole number from 100 to 100000000.");
  const currency = b.currency === undefined ? (fromPlan ? fallback!.currency : "aud") : typeof b.currency === "string" ? b.currency.toLowerCase() : "";
  if (!CURRENCIES.has(currency)) problems.push(`currency must be one of ${[...CURRENCIES].join(", ")}.`);
  const day = (v: unknown, name: string) => {
    if (v === undefined || v === null) return null;
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))) return v;
    problems.push(`${name} must be a date written YYYY-MM-DD.`);
    return null;
  };
  const periodStart = day(b.periodStart, "periodStart");
  const periodEnd = day(b.periodEnd, "periodEnd");
  if (periodStart && periodEnd && periodEnd < periodStart) problems.push("periodEnd is before periodStart.");
  const days = b.daysUntilDue === undefined ? 30 : b.daysUntilDue;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 120) problems.push("daysUntilDue must be a whole number from 1 to 120.");
  if (b.send !== undefined && typeof b.send !== "boolean") problems.push("send must be true or false.");
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    value: { description, amountCents: amount as number, currency, periodStart, periodEnd, daysUntilDue: days as number, send: b.send === true },
  };
}

async function ensureCustomer(stripe: Stripe, institutionId: string): Promise<string> {
  const inst = await prisma.institution.findUnique({
    where: { id: institutionId },
    select: { name: true, stripeCustomerId: true, members: { where: { role: "owner", removedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { user: { select: { email: true } } } } },
  });
  if (!inst) throw new Error("Institution not found");
  if (inst.stripeCustomerId) return inst.stripeCustomerId;
  const customer = await stripe.customers.create(
    { name: inst.name, email: inst.members[0]?.user.email, metadata: { lensInstitutionId: institutionId } },
    { idempotencyKey: `lens-institution-customer-${institutionId}` },
  );
  await prisma.institution.update({ where: { id: institutionId }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

export type InvoiceOutcome = { ok: true; invoiceId: string; viaStripe: boolean } | { ok: false; status: number; error: string };

/** A repeat of the same invoice within this window is treated as a retry of the first (see createInstitutionInvoice). */
const RETRY_WINDOW_MS = 24 * 3600_000;

export async function createInstitutionInvoice(institutionId: string, input: InvoiceInput): Promise<InvoiceOutcome> {
  const inst = await prisma.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true, stripeCustomerId: true, members: { where: { role: "owner", removedAt: null }, take: 1, select: { userId: true } } },
  });
  if (!inst) return { ok: false, status: 404, error: "Institution not found." };
  const stripe = getBillingStripe();
  // Stripe bills a customer by email. With no Stripe customer yet and no owner to take it from, Stripe would make an
  // invoice with nobody to send it to (and sending would fail after it was finalised), so nothing is created.
  if (stripe && !inst.stripeCustomerId && inst.members.length === 0) {
    return { ok: false, status: 409, error: "This institution has no owner yet, so there is no one to bill. Wait until the owner accepts the invitation, or bill it by hand." };
  }

  const fields = {
    institutionId,
    description: input.description,
    amountCents: input.amountCents,
    currency: input.currency,
    periodStart: input.periodStart ? new Date(input.periodStart) : null,
    periodEnd: input.periodEnd ? new Date(input.periodEnd) : null,
  };
  // NexBoard retries a call that timed out, which used to bill the institution twice. The same invoice (same
  // institution, description, amount, currency and period) asked for again within a day is that retry: the first one
  // is answered, or finished if Stripe failed part-way (Stripe's idempotency keys are per record, so nothing doubles).
  const earlier = await prisma.institutionInvoice.findFirst({
    where: { ...fields, createdAt: { gte: new Date(Date.now() - RETRY_WINDOW_MS) } },
    orderBy: { createdAt: "desc" },
    select: { id: true, stripeInvoiceId: true },
  });
  if (earlier?.stripeInvoiceId) return { ok: true, invoiceId: earlier.id, viaStripe: true };

  const record =
    earlier ??
    (await prisma.institutionInvoice.create({
      data: { ...fields, dueAt: new Date(Date.now() + input.daysUntilDue * 86_400_000) },
      select: { id: true },
    }));

  if (!stripe) return { ok: true, invoiceId: record.id, viaStripe: false };

  try {
    const customer = await ensureCustomer(stripe, institutionId);
    const created = await stripe.invoices.create(
      {
        customer,
        collection_method: "send_invoice",
        days_until_due: input.daysUntilDue,
        auto_advance: false,
        currency: input.currency,
        description: `Lens Academic: ${input.description}`,
        metadata: { lensInstitutionId: institutionId, lensInstitutionInvoiceId: record.id },
      },
      { idempotencyKey: `lens-institution-invoice-${record.id}` },
    );
    await stripe.invoiceItems.create(
      { customer, invoice: created.id, amount: input.amountCents, currency: input.currency, description: input.description },
      { idempotencyKey: `lens-institution-invoice-item-${record.id}` },
    );
    // On a retry the invoice may already be finalised (and sent): only a draft is finalised, and only then sent, so a
    // retry never emails the institution a second time.
    const current = await stripe.invoices.retrieve(created.id!);
    let invoice = current;
    if (current.status === "draft") {
      invoice = await stripe.invoices.finalizeInvoice(created.id!, { auto_advance: false });
      // Sending needs an email on the invoice; without one the finalised invoice is kept (with its link) unsent.
      if (input.send && invoice.customer_email) invoice = await stripe.invoices.sendInvoice(invoice.id!);
      else if (input.send) console.warn("[institution-invoice] not sent: the Stripe customer has no email", { institutionId });
    }
    await prisma.institutionInvoice.update({
      where: { id: record.id },
      data: { stripeInvoiceId: invoice.id, number: invoice.number, hostedUrl: invoice.hosted_invoice_url ?? null, status: invoice.status ?? "open" },
    });
  } catch (e) {
    console.error("[institution-invoice] Stripe failed; kept as a draft record", { error: e instanceof Error ? e.message : String(e) });
    return { ok: false, status: 502, error: "Stripe could not create the invoice. It is saved as a draft in Lens; try again or bill it by hand." };
  }
  const managers = await institutionManagers(institutionId);
  if (managers.length) {
    await prisma.notification.createMany({
      data: managers.map((userId) => ({ userId, type: "system", text: `A Lens Academic invoice for ${inst.name} is ready: see Plan & billing in the Institution Console.` })),
    });
  }
  return { ok: true, invoiceId: record.id, viaStripe: true };
}

/** Billing webhook: keep an institution invoice's status in step with Stripe. Does nothing for other invoices. */
export async function syncInstitutionInvoice(invoice: Stripe.Invoice): Promise<boolean> {
  const localId = invoice.metadata?.lensInstitutionInvoiceId;
  if (!localId || !invoice.id) return false;
  const paidAt = invoice.status === "paid" ? new Date((invoice.status_transitions?.paid_at ?? Math.floor(Date.now() / 1000)) * 1000) : null;
  await prisma.institutionInvoice.updateMany({
    where: { id: localId },
    data: { status: invoice.status ?? "open", stripeInvoiceId: invoice.id, number: invoice.number, hostedUrl: invoice.hosted_invoice_url ?? null, ...(paidAt ? { paidAt } : {}) },
  });
  return true;
}

export interface InvoiceView {
  id: string;
  description: string;
  amount: string;
  status: string;
  number: string | null;
  hostedUrl: string | null;
  dueAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export async function invoicesFor(institutionId: string): Promise<InvoiceView[]> {
  const rows = await prisma.institutionInvoice.findMany({ where: { institutionId }, orderBy: { createdAt: "desc" }, take: 50 });
  return rows.map((r) => ({
    id: r.id,
    description: r.description,
    amount: new Intl.NumberFormat("en-AU", { style: "currency", currency: r.currency.toUpperCase() }).format(r.amountCents / 100),
    status: r.status,
    number: r.number,
    hostedUrl: r.hostedUrl,
    dueAt: r.dueAt?.toISOString() ?? null,
    paidAt: r.paidAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
