import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { GraduationCapIcon } from "@/components/ui/icons";
import { Container } from "@/components/ui/Primitives";
import { publicPortfolio } from "@/lib/research/career";
import { formatDate } from "@/lib/research/document";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ username: string }> };

const load = cache(async (username: string) => publicPortfolio(decodeURIComponent(username)));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).username);
  if (!p) return { robots: { index: false } };
  return { title: `${p.name} · Research portfolio · MYHitch Lens`, description: p.bio?.slice(0, 160) || `${p.name}'s research on MYHitch Lens.` };
}

/** A student's public research portfolio (only when they turn it on in the Research Studio). Never shows an email. */
export default async function StudentPortfolio({ params }: Props) {
  const p = await load((await params).username);
  if (!p) notFound();
  const isStudent = p.institution?.role === "Student";
  return (
    <Container className="py-14">
      <div className="mx-auto max-w-3xl">
        <header className="mb-8 flex flex-wrap items-center gap-5">
          {p.avatarUrl && /^(https:\/\/|\/uploads\/)/.test(p.avatarUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.avatarUrl} alt="" className="size-20 rounded-full object-cover" />
          ) : (
            <span className="flex size-20 items-center justify-center rounded-full bg-primary-glow font-heading text-[28px] font-semibold text-primary">{p.name.slice(0, 1)}</span>
          )}
          <div className="min-w-0">
            <h1 className="font-heading text-[30px] font-bold text-text-main">{p.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-text-muted">
              {p.institution && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-glow px-3 py-1 font-semibold text-primary">
                  <GraduationCapIcon className="size-[14px]" />
                  {isStudent ? "Student" : p.institution.role} ·{" "}
                  <Link href={`/institutions/${p.institution.slug}`} className="hover:underline">
                    {p.institution.name}
                  </Link>
                </span>
              )}
              <span>
                Contributor Score {p.contributorPoints} ({p.contributorTier})
              </span>
              {p.orcidId && (
                <a href={`https://orcid.org/${p.orcidId}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary">
                  ORCID {p.orcidId}
                  {p.orcidVerified ? " ✓" : ""}
                </a>
              )}
            </div>
          </div>
        </header>
        {p.bio && <p className="mb-6 text-[15px] leading-relaxed text-text-main">{p.bio}</p>}
        {p.education && (
          <section className="mb-6">
            <h2 className="mb-2 font-heading text-[18px] font-semibold text-text-main">Education</h2>
            <p className="text-[14.5px] text-text-main">{p.education}</p>
          </section>
        )}
        <section className="mb-6">
          <h2 className="mb-2 font-heading text-[18px] font-semibold text-text-main">Research</h2>
          {p.publications.length === 0 ? (
            <p className="text-[14px] text-text-muted">No published papers yet.</p>
          ) : (
            <ul className="grid gap-3">
              {p.publications.map((a) => (
                <li key={a.slug} className="rounded-xl border border-line/60 bg-bg-secondary p-4">
                  <Link href={`/article?id=${encodeURIComponent(a.slug)}`} className="font-heading text-[16px] font-semibold text-text-main hover:text-primary">
                    {a.title}
                  </Link>
                  <p className="text-[12.5px] text-text-muted">
                    {a.contentType}
                    {a.institution ? ` · ${a.institution}` : ""}
                    {a.publishedAt ? ` · ${formatDate(a.publishedAt)}` : ""}
                    {a.doi ? ` · DOI ${a.doi}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        {p.awards.length > 0 && (
          <section className="mb-6">
            <h2 className="mb-2 font-heading text-[18px] font-semibold text-text-main">Awards</h2>
            <ul className="list-disc pl-5 text-[14.5px] text-text-main">
              {p.awards.map((a, i) => (
                <li key={i}>
                  <strong>{a.award}</strong> for “{a.paperTitle}”
                </li>
              ))}
            </ul>
          </section>
        )}
        {p.skills.length > 0 && (
          <section className="mb-6">
            <h2 className="mb-2 font-heading text-[18px] font-semibold text-text-main">Skills and interests</h2>
            <div className="flex flex-wrap gap-1.5">
              {p.skills.map((s) => (
                <span key={s} className="rounded-full bg-bg-tertiary px-3 py-1 text-[12.5px] text-text-main">
                  {s}
                </span>
              ))}
            </div>
          </section>
        )}
        <p className="text-[12.5px] text-text-muted">
          {p.peerReviews} peer review{p.peerReviews === 1 ? "" : "s"} given · on Lens since {formatDate(p.memberSince)}
        </p>
      </div>
    </Container>
  );
}
