import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { templateById } from "@/lib/research/templates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Verify a certificate of publication | MYHitch Lens", robots: { index: false } };

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

/**
 * Public page: checks a Research Studio "Certificate of Publication" by the Certificate ID printed on it. A certificate is
 * valid while the paper's article is published; the page shows what the certificate states (the authors, the date, the
 * institution) so whoever was handed it can compare. The title of an article kept to the Lens Academic feed isn't shown.
 */
export default async function VerifyCertificatePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id: raw } = await searchParams;
  const id = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  const paper = id
    ? await prisma.researchPaper.findUnique({
        where: { id },
        select: {
          title: true,
          paperType: true,
          award: true,
          owner: { select: { displayName: true } },
          institution: { select: { name: true } },
          members: { where: { role: "coauthor" }, select: { user: { select: { displayName: true } } } },
          article: { select: { id: true, status: true, publishedAt: true, academicOnly: true } },
        },
      })
    : null;
  const valid = paper?.article?.status === "published";

  return (
    <main className="mx-auto max-w-[640px] px-5 py-12">
      <Link href="/" className="text-[13px] font-semibold text-primary hover:underline">
        ← MYHitch Lens
      </Link>
      <h1 className="mt-4 mb-1 font-heading text-2xl font-bold text-text-main">Verify a certificate of publication</h1>
      <p className="mb-6 text-[13px] text-text-muted">Enter the Certificate ID printed at the foot of the certificate.</p>

      <form method="get" className="mb-6 flex gap-2">
        <input
          name="id"
          defaultValue={id}
          placeholder="Certificate ID"
          aria-label="Certificate ID"
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg-secondary px-3 py-2 text-[14px] text-text-main"
        />
        <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-[14px] font-semibold text-text-inverse">
          Check
        </button>
      </form>

      {id &&
        (!paper || !valid ? (
          <div className="rounded-xl border border-line bg-bg-secondary p-6 text-[13.5px] text-text-muted">
            No valid certificate has this ID. The ID may be mistyped, or the article is no longer published on MYHitch Lens.
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-bg-secondary p-6 text-[14px] leading-[1.7] text-text-main">
            <p className="mb-3 font-heading text-[16px] font-bold text-success">Valid certificate</p>
            <p>
              A {templateById(paper.paperType).name.toLowerCase()}
              {paper.article!.academicOnly ? "" : <> titled <em>“{paper.title || "Untitled paper"}”</em></>} by{" "}
              <strong>{[paper.owner.displayName, ...paper.members.map((m) => m.user.displayName)].join(", ")}</strong>, published on MYHitch Lens
              {paper.article!.publishedAt ? ` on ${DATE.format(paper.article!.publishedAt)}` : ""}
              {paper.institution ? ` through ${paper.institution.name}` : ""}.
            </p>
            {paper.award && <p className="mt-2">Award: {paper.award}</p>}
            {!paper.article!.academicOnly && (
              <p className="mt-3">
                <Link href={`/article?id=${paper.article!.id}`} className="font-semibold text-primary hover:underline">
                  Read the article
                </Link>
              </p>
            )}
          </div>
        ))}
    </main>
  );
}
