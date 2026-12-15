import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { licenseLabel } from "@/lib/licenses";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/research/document";
import { loadPaper } from "@/lib/research/papers";
import { templateById } from "@/lib/research/templates";

import { PrintBar } from "../../PrintBar";
import { PRINT_CSS } from "../../printCss";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Certificate of publication", robots: { index: false } };

const CSS = `
.cert{font-family:Georgia,'Times New Roman',serif;color:#1f2933;text-align:center;border:10px double #1e3a8a;padding:56px 48px;max-width:860px;margin:24px auto;background:#fff}
.cert h1{font-size:34px;letter-spacing:.06em;margin:0 0 6px;color:#1e3a8a;text-transform:uppercase}
.cert .sub{font-size:14px;color:#52606d;margin:0 0 36px;letter-spacing:.12em;text-transform:uppercase}
.cert .title{font-size:24px;font-style:italic;margin:12px 0 18px}
.cert .names{font-size:20px;font-weight:bold;margin:8px 0}
.cert p{font-size:15px;line-height:1.6;margin:6px 0}
.cert .meta{margin-top:34px;font-size:12.5px;color:#52606d}
@media print{.cert{margin:0;max-width:none}}
`;

/** A certificate for a Research Studio paper published on Lens. Only for papers whose article is published. */
export default async function Certificate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const view = await loadPaper(session.user.id, id);
  if (!view || view.article?.status !== "published") notFound();
  const article = await prisma.article.findUnique({ where: { id: view.article.id }, select: { doi: true, publishedAt: true, license: true } });
  const authors = [view.owner.name, ...view.members.filter((m) => m.role === "coauthor").map((m) => m.name)];
  const base = (process.env.AUTH_URL ?? "").replace(/\/+$/, "");
  const url = `${base}/article?id=${view.article.id}`;

  return (
    <>
      <style>{PRINT_CSS + CSS}</style>
      <PrintBar label="Print / Save certificate as PDF" />
      <main className="cert">
        <h1>Certificate of Publication</h1>
        <p className="sub">MYHitch Lens{view.institution ? ` · ${view.institution.name}` : ""}</p>
        <p>This certifies that the {templateById(view.paperType).name.toLowerCase()}</p>
        <p className="title">“{view.title || "Untitled paper"}”</p>
        <p>by</p>
        <p className="names">{authors.join(", ")}</p>
        <p>
          was published on MYHitch Lens on <strong>{formatDate((article?.publishedAt ?? new Date()).toISOString())}</strong>
          {view.institution ? (
            <>
              {" "}
              through <strong>{view.institution.name}</strong>
            </>
          ) : null}
          , after Lens&apos;s editorial and integrity checks.
        </p>
        {view.award && (
          <p>
            Recognised with the award <strong>{view.award}</strong>.
          </p>
        )}
        <div className="meta">
          <p>Licence: {licenseLabel(article?.license ?? view.license)}</p>
          {article?.doi && <p>DOI: {article.doi}</p>}
          {base && <p>Read it at {url}</p>}
          <p>Certificate ID: {view.id}</p>
          {base && <p>Check it at {base}/verify/certificate?id={encodeURIComponent(view.id)}</p>}
        </div>
      </main>
    </>
  );
}
