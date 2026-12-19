import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { createInstitutionInvoice, parseInvoiceInput } from "@/lib/institutionBilling";
import { invoiceForNexboard } from "@/lib/nexboardInstitutions";
import { prisma } from "@/lib/prisma";
import { academicPlanRows } from "@/lib/academicPlans";
import { keptAcademicPrice } from "@/lib/nexboardNotices";
import { academicAdjustBp } from "@/lib/businessTerms";
import { adjustedCents } from "@/lib/businessTermsRules";
import { NEXBOARD_ACTOR, recordStaffAction } from "@/lib/staffAudit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardGet(request, "academic invoices", async () => {
    const rows = await prisma.institutionInvoice.findMany({ where: { institutionId: id.slice(0, 100) }, orderBy: { createdAt: "desc" }, take: 200 });
    return okJson("lens_academic_invoices_v1", rows.map(invoiceForNexboard), { platform: "lens", meta: { count: rows.length } });
  });
}

/**
 * Raise an invoice for the institution. Body { description, amountCents?, currency?="aud", periodStart?, periodEnd?,
 * daysUntilDue?=30, send?=false }. Without amountCents the institution plan's price and currency are used (NexBoard
 * plan 13zz18), or the price it keeps until its renewal after a "move_at_renewal" change (nexboardNotices.ts), adjusted by
 * the institution's own terms in effect now (businessTerms.ts); a plan with
 * no price needs amountCents. With Stripe set up it is created and finalised in Stripe
 * (send: true also emails it); without Stripe it is kept as a draft record. 201 with the invoice.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardPost(request, "academic invoice (create)", async (body) => {
    const inst = await prisma.institution.findUnique({ where: { id: id.slice(0, 100) }, select: { plan: true } });
    const planRow = inst ? (await academicPlanRows())[inst.plan] : null;
    const listCents = inst ? ((await keptAcademicPrice(id.slice(0, 100))) ?? planRow?.amountCents) : null;
    // the institution's own terms (NexBoard plan 13zz66): a percentage off or on top of the plan's price
    const amountCents = listCents ? adjustedCents(listCents, await academicAdjustBp(id.slice(0, 100))) : listCents;
    const parsed = parseInvoiceInput(body, planRow?.basis === "period" && amountCents ? { amountCents, currency: planRow.currency } : null);
    if (!parsed.ok) return problemsJson("The invoice has problems.", parsed.problems);
    const r = await createInstitutionInvoice(id.slice(0, 100), parsed.value);
    if (!r.ok) return statusJson({ error: r.error }, r.status);
    await recordStaffAction(NEXBOARD_ACTOR, "nexboard.invoice_create", { type: "invoice", id: r.invoiceId }, `institution ${id.slice(0, 100)} · ${parsed.value.description} · ${parsed.value.amountCents} cents`);
    const row = await prisma.institutionInvoice.findUnique({ where: { id: r.invoiceId } });
    return statusJson({ contract: "lens_academic_invoice_v1", platform: "lens", asOf: new Date().toISOString(), data: { ...invoiceForNexboard(row!), viaStripe: r.viaStripe } }, 201);
  });
}
