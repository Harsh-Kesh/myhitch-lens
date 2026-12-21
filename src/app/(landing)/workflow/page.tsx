"use client";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { Container, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";

const STEPS = [
  {
    number: "01",
    title: "Author verification",
    text: "Authors register, then pass identity, domain and credentials checks before they can publish.",
  },
  {
    number: "02",
    title: "Choose a plan",
    text: "Start free, or choose Creator, Professional or Business for more articles, better tools, earnings and team accounts.",
  },
  {
    number: "03",
    title: "Write or upload",
    text: "Draft reports and whitepapers in the editor, or drag and drop a Word or PDF file and Lens formats it for you.",
  },
  {
    number: "04",
    title: "Originality Checks",
    text: "Each submission is checked for plagiarism and AI-generated text. In the Research Studio, references are looked up by DOI and checked against retraction records.",
  },
  {
    number: "05",
    title: "Editorial Review",
    text: "A Lens editor reads the submission with its originality results, then approves it, asks for changes with a note, or declines it. Lens Academic institutions can review their members' work first.",
  },
  {
    number: "06",
    title: "Publishing",
    text: "Approved articles are published straight away or on a scheduled date, with their licence and a public page to verify the article.",
  },
  {
    number: "07",
    title: "Reader Engagement",
    text: "Readers find articles through search and categories. They follow authors, bookmark and like articles, and join the discussion in the comments.",
  },
  {
    number: "08",
    title: "Earnings",
    text: "Authors track views and earnings in their dashboard and are paid under their plan.",
  },
  {
    number: "09",
    title: "Public review record",
    text: "Each article’s verification page shows its review history, so compliance officers, academic boards and readers can check how it was approved.",
  },
];

/** `.workflow-card` from the page-scoped <style> block. */
const workflowCard =
  "flex flex-col gap-5 rounded-2xl border border-line bg-bg-primary p-8 text-left transition-all duration-[250ms] hover:-translate-y-[5px] hover:border-primary max-[480px]:p-6";

export default function WorkflowPage() {
  const rootRef = useGsapReveal<HTMLDivElement>([
    { ...HERO_REVEAL, y: 20, duration: 0.6, stagger: 0.1 },
  ]);

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.workflow, 1800)}
        imagePosition="left"
        badge="Editorial workflow"
        title={
          <>
            How an article goes <HeroAccent>from draft to published</HeroAccent>
          </>
        }
        subtitle="Our editorial workflow in nine steps – from author verification to publishing, earnings and a public review record."
      />

      <main className="py-15">
        <Container>
          {/* Workflow Steps Grid */}
          <div className="mt-10 grid w-full grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-[30px] max-[480px]:gap-5">
            {STEPS.map((step) => (
              <div key={step.number} className={workflowCard}>
                <div className="flex size-12 items-center justify-center rounded-xl border border-primary bg-primary-glow text-lg font-extrabold text-primary">
                  {step.number}
                </div>
                <h3 className="m-0 font-heading text-xl leading-[1.25] font-bold text-text-main max-[480px]:text-lg">
                  {step.title}
                </h3>
                <p className="m-0 text-[14.5px] leading-[1.6] text-text-muted">
                  {step.text}
                </p>
              </div>
            ))}
          </div>
        </Container>
      </main>
    </div>
  );
}
