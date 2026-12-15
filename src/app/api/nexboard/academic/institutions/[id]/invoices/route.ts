import { nexboardGet, nexboardPost, okJson, problemsJson, statusJson } from "@/lib/nexboardApi";
import { createInstitutionInvoice, parseInvoiceInput } from "@/lib/institutionBilling";
import { invoiceForNexboard } from "@/lib/nexboardInstitutions";
import { prisma } from "@/lib/prisma";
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
 * Raise an invoice for the institution. Body { description, amountCents, currency?="aud", periodStart?, periodEnd?,
 * daysUntilDue?=30, send?=false }. With Stripe set up it is created and finalised in Stripe (send: true also emails it);
 * without Stripe it is kept as a draft record. 201 with the invoice.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  return nexboardPost(request, "academic invoice (create)", async (body) => {
    const parsed = parseInvoiceInput(body);
    if (!parsed.ok) return problemsJson("The invoice has problems.", parsed.problems);
    const r = await createInstitutionInvoice(id.slice(0, 100), parsed.value);
    if (!r.ok) return statusJson({ error: r.error }, r.status);
    await recordStaffAction(NEXBOARD_ACTOR, "nexboard.invoice_create", { type: "invoice", id: r.invoiceId }, `institution ${id.slice(0, 100)} · ${parsed.value.description} · ${parsed.value.amountCents} cents`);
    const row = await prisma.institutionInvoice.findUnique({ where: { id: r.invoiceId } });
    return statusJson({ contract: "lens_academic_invoice_v1", platform: "lens", asOf: new Date().toISOString(), data: { ...invoiceForNexboard(row!), viaStripe: r.viaStripe } }, 201);
  });
}
