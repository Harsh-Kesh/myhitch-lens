import { notFound } from "next/navigation";

import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { magazineFooter } from "@/lib/companyMagazineRules";
import { previewAllowed, previewPages } from "@/lib/nexboardBusiness";

export const dynamic = "force-dynamic";
export const metadata = { title: "Business magazine page | MYHitch Lens", robots: { index: false, follow: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ exp?: string; sig?: string }> };

/**
 * A read-only view of one company's Business magazine pages for MYHitch NexBoard's reviewers (NexBoard plan 13zz71).
 * Opened only through a link NexBoard signs with the shared key; anything else is "not found".
 */
export default async function BusinessPreviewPage({ params, searchParams }: Props) {
  const [{ id }, { exp, sig }] = await Promise.all([params, searchParams]);
  if (!previewAllowed(id, exp, sig)) notFound();
  const data = await previewPages(id);
  if (!data) notFound();
  return (
    <main className="mx-auto flex max-w-[860px] flex-col gap-6 px-4 py-8">
      <header>
        <p className="text-[12px] font-semibold tracking-wider text-text-muted uppercase">{data.magazine ? `Own magazine: ${data.magazine.name}` : "MYHitch Lens Business"} · {data.label} issue</p>
        <h1 className="font-heading text-2xl font-bold text-text-main">{data.magazine ? `${data.magazine.title} (${data.orgName})` : data.orgName}</h1>
        <p className="text-[13px] text-text-muted">
          {data.pages.length} page{data.pages.length === 1 ? "" : "s"}, shown as readers will see them. Read only.
        </p>
      </header>
      {data.pages.map((p, i) => (
        <section key={i} aria-label={`Page ${i + 1}`} className="overflow-hidden rounded shadow ring-1 ring-black/10">
          <BusinessPageCanvas
            design={p}
            orgName={data.orgName}
            pageNumber={i + 1}
            footer={data.magazine ? magazineFooter(data.magazine.name, data.label, p, i) : undefined}
          />
        </section>
      ))}
    </main>
  );
}
