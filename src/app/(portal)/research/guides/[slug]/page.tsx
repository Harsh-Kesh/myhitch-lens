import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { guideBySlug, GUIDES } from "@/lib/research/guides";

import { StudioHeader } from "../../StudioHeader";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = guideBySlug((await params).slug);
  return { title: g ? `${g.title} · Research Studio` : "Guide" };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  const i = GUIDES.findIndex((x) => x.slug === g.slug);
  const next = GUIDES[i + 1];
  return (
    <>
      <StudioHeader title={g.title} subtitle={`${g.summary} · ${g.minutes} min read`} />
      <article className="mx-auto max-w-3xl rounded-xl border border-line/60 bg-bg-secondary p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-[640px]:p-5">
        {g.blocks.map((b) => (
          <section key={b.heading} className="mb-6 last:mb-0">
            <h3 className="mb-2 font-heading text-[17px] font-semibold text-text-main">{b.heading}</h3>
            {b.text?.map((t, j) => (
              <p key={j} className="mb-2 text-[14.5px] leading-[1.75] text-text-main">
                {t}
              </p>
            ))}
            {b.bullets && (
              <ul className="list-disc pl-5 text-[14.5px] leading-[1.75] text-text-main">
                {b.bullets.map((t, j) => (
                  <li key={j}>{t}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <div className="mt-8 flex flex-wrap justify-between gap-3 border-t border-line/60 pt-4 text-[13px] font-semibold">
          <Link href="/research/guides" className="text-text-muted hover:text-primary">
            ← All guides
          </Link>
          {next && (
            <Link href={`/research/guides/${next.slug}`} className="text-primary">
              Next: {next.title} →
            </Link>
          )}
        </div>
      </article>
    </>
  );
}
