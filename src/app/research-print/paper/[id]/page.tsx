import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { docOfView, metaOfView, paperDocumentHtml } from "@/lib/research/document";
import { loadPaper } from "@/lib/research/papers";
import { PAPER_CSS } from "@/lib/research/render";

import { PrintBar } from "../../PrintBar";
import { PRINT_CSS } from "../../printCss";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Print paper", robots: { index: false } };

/** The paper with its title page, laid out for printing or saving as PDF from the browser. */
export default async function PrintPaper({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const view = await loadPaper(session.user.id, id);
  if (!view) notFound();
  // Everything in the HTML is escaped or sanitised by renderPaper / paperDocumentHtml.
  const html = paperDocumentHtml(docOfView(view), metaOfView(view), { titlePage: true, mathAs: "mathml", headingLevel: 2 });
  return (
    <>
      <style>{PAPER_CSS + PRINT_CSS}</style>
      <PrintBar />
      <main className="print-sheet">
        <div className="paper" dangerouslySetInnerHTML={{ __html: html }} />
      </main>
    </>
  );
}
