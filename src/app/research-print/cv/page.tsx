import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { myPortfolio } from "@/lib/research/career";
import { formatDate } from "@/lib/research/document";

import { PrintBar } from "../PrintBar";
import { PRINT_CSS } from "../printCss";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CV", robots: { index: false } };

const CSS = `
.cv{font-family:Georgia,'Times New Roman',serif;color:#1f2933;line-height:1.55;font-size:14.5px}
.cv h1{font-size:28px;margin:0}
.cv h2{font-size:15px;text-transform:uppercase;letter-spacing:.08em;color:#1e3a8a;border-bottom:1px solid #cbd2d9;padding-bottom:4px;margin:26px 0 10px}
.cv .muted{color:#52606d}
.cv ul{padding-left:18px;margin:0}
.cv li{margin:0 0 6px}
`;

/** The student's academic CV from their Lens record, for printing or saving as PDF. */
export default async function CvPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const p = await myPortfolio(session.user.id);
  if (!p) redirect("/research/career");
  return (
    <>
      <style>{PRINT_CSS + CSS}</style>
      <PrintBar label="Print / Save CV as PDF" />
      <main className="print-sheet cv">
        <h1>{p.name}</h1>
        <p className="muted">
          {p.email}
          {p.website ? ` · ${p.website}` : ""}
          {p.orcidId ? ` · ORCID ${p.orcidId}${p.orcidVerified ? " (verified)" : ""}` : ""}
        </p>
        {p.institution && (
          <p className="muted">
            {p.institution.role} · {p.institution.name}
          </p>
        )}
        {p.bio && (
          <>
            <h2>Profile</h2>
            <p>{p.bio}</p>
          </>
        )}
        {p.education && (
          <>
            <h2>Education</h2>
            <p>{p.education}</p>
          </>
        )}
        <h2>Publications</h2>
        {p.publications.length === 0 ? (
          <p className="muted">No publications yet.</p>
        ) : (
          <ul>
            {p.publications.map((a) => (
              <li key={a.slug}>
                <strong>{a.title}</strong>. {a.contentType}, MYHitch Lens{a.institution ? ` (${a.institution})` : ""}
                {a.publishedAt ? `, ${formatDate(a.publishedAt)}` : ""}.{a.doi ? ` https://doi.org/${a.doi}` : ""}
              </li>
            ))}
          </ul>
        )}
        {p.awards.length > 0 && (
          <>
            <h2>Awards</h2>
            <ul>
              {p.awards.map((a, i) => (
                <li key={i}>
                  <strong>{a.award}</strong> for “{a.paperTitle}”{a.awardedAt ? `, ${formatDate(a.awardedAt)}` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
        {p.skills.length > 0 && (
          <>
            <h2>Skills and interests</h2>
            <p>{p.skills.join(" · ")}</p>
          </>
        )}
        <h2>Service to the research community</h2>
        <p>
          {p.peerReviews} peer review{p.peerReviews === 1 ? "" : "s"} given · Lens Contributor Score {p.contributorPoints} ({p.contributorTier})
        </p>
      </main>
    </>
  );
}
