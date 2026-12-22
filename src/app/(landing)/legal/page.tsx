import type { Metadata } from "next";
import Link from "next/link";

import { Container } from "@/components/ui/Primitives";
import { legalIndex } from "@/lib/legalDocs";
import { pagePath } from "@/lib/legalDocRules";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Legal" };

const day = (d: Date) => d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

/** Every legal document live on Lens now, linked to its own page, then the pages still showing typed legal text. */
export default async function LegalIndexPage() {
  const { live, handTyped } = await legalIndex().catch((e) => {
    console.error("[legal] list could not be read", e instanceof Error ? e.message : e);
    return { live: [], handTyped: [] };
  });
  return (
    <main className="py-24">
      <Container className="max-w-3xl">
        <h1 className="font-heading text-3xl font-bold text-text-main">Legal</h1>
        <p className="mt-4 text-[15px] text-text-muted">The terms and policies that apply when you use MYHitch Lens.</p>
        {live.length ? (
          <ul className="mt-8 space-y-4">
            {live.map((d) => (
              <li key={d.documentId}>
                <Link href={pagePath(d.type)} className="font-semibold text-primary underline">
                  {d.title}
                </Link>
                <p className="text-[12.5px] text-text-muted">In effect from {day(d.effectiveFrom)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-8 text-[15px] text-text-muted">MYHitch&apos;s legal documents will be listed here once they are published.</p>
        )}
        {handTyped.length > 0 && (
          <section className="mt-10">
            <h2 className="font-heading text-lg font-bold text-text-main">Also in use</h2>
            <ul className="mt-4 space-y-2">
              {handTyped.map((p) => (
                <li key={p.path}>
                  {/* the title without its note for NexBoard, in brackets */}
                  <Link href={p.path} className="text-primary underline">
                    {p.title.replace(/ \(.*\)$/, "")}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Container>
    </main>
  );
}
