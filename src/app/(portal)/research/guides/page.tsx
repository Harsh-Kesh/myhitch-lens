import type { Metadata } from "next";
import Link from "next/link";

import { GUIDES } from "@/lib/research/guides";

import { StudioHeader } from "../StudioHeader";

export const metadata: Metadata = { title: "Guides · Research Studio" };

export default async function GuidesPage() {
  return (
    <>
      <StudioHeader title="Research guides" subtitle="Short, practical guides to research and academic writing." />
      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1">
        {GUIDES.map((g) => (
          <Link key={g.slug} href={`/research/guides/${g.slug}`} className="rounded-xl border border-line/60 bg-bg-secondary p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-primary/50">
            <p className="font-heading text-[15px] font-semibold text-text-main">{g.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-text-muted">{g.summary}</p>
            <p className="mt-3 text-[11.5px] font-semibold text-primary">{g.minutes} min read →</p>
          </Link>
        ))}
      </div>
    </>
  );
}
