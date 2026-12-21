"use client";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";

const SECTIONS = [
  {
    heading: "Our vision",
    body: "The web is filling up with AI-generated spam and unverified opinion. We built MYHitch Lens to be a publishing platform readers can trust, and our mission is to restore trust in company reports, research papers, news and specialist blogs.",
  },
  {
    heading: "Verified authors only",
    body: "Only people and companies who pass our verification can publish. We check email domains, professional citation history and social profiles. Authors earn ratings and reputation badges as their portfolios grow.",
  },
  {
    heading: "AI assists – it never writes",
    body: "AI-written articles are not allowed on MYHitch Lens. Our AI tools assist authors instead, suggesting grammar and clarity fixes, summaries and SEO keywords. Every submission is also checked for plagiarism and AI-generated text.",
  },
  {
    heading: "Human editors approve every article",
    body: "A Lens editor reviews every submission before it goes live, checking that it respects copyright, meets our editorial standards and includes verifiable citations.",
  },
];

export default function AboutPage() {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.team, 1800)}
        badge="Trusted Knowledge. Verified Voices."
        title={
          <>
            Why <HeroAccent>MYHitch Lens</HeroAccent> exists
          </>
        }
        subtitle="MYHitch Lens pairs helpful AI tools with strict human editing, so every article you read comes from a verified author and has passed review."
      />

      <main className="py-15">
        <div className="lx-wrap">
          {/* `.editor-workspace` reused as a long-form reading panel */}
          <div className="gap-x-14 rounded-xl border border-line bg-bg-secondary p-10 min-[1100px]:columns-2 text-[15.5px] leading-[1.8] text-text-muted max-[768px]:p-7 max-[480px]:p-5 max-[480px]:text-[15px]">
            {SECTIONS.map((section) => (
              <div key={section.heading} className="mb-6 break-inside-avoid last:mb-0">
                <h3 className="mb-2 font-heading text-lg leading-[1.25] font-bold text-text-main">
                  {section.heading}
                </h3>
                <p>{section.body}</p>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
