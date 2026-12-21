"use client";

import Link from "next/link";
import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { ButtonLink } from "@/components/ui/Button";
import { CheckCircleIcon, GraduationCapIcon, ShieldIcon, SparklesIcon, UsersGroupIcon } from "@/components/ui/icons";
import { BadgePill, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";

const ABOUT = [
  {
    icon: GraduationCapIcon,
    heading: "Built for universities",
    body: "A home on Lens for faculty research, student theses, conference and working papers, published under your institution's name.",
  },
  {
    icon: ShieldIcon,
    heading: "The same trusted checks",
    body: "Every academic article goes through the same checks as the rest of Lens: AI writing review, a Copyleaks originality and AI-content scan, a legal check and human editorial review.",
  },
  {
    icon: UsersGroupIcon,
    heading: "Verified by your institution",
    body: "Access is tied to your university's own email domain, so readers know each author really belongs to the institution.",
  },
  {
    icon: SparklesIcon,
    heading: "Seen by industry",
    body: "Researchers can mark work as open to industry, so companies on MYHitch can find it and reach out about partnerships and sponsorship.",
  },
];

const STEPS = [
  { title: "Request access", body: "Someone authorised at the university fills in the request form with the institution's details." },
  { title: "MYHitch reviews it", body: "Our team checks the institution and the contact on MYHitch NexBoard, usually within a few working days." },
  { title: "Your owner sets it up", body: "Once approved, the contact you named becomes the Owner, with a MYHitch business profile. They invite your staff, and students join with their student email." },
  { title: "Publish and be found", body: "Staff and students publish to the Lens Academic feed, with the usual checks and editorial review." },
];

const MEMBER_FEATURES = [
  { title: "The Lens Academic feed", body: "Research articles, theses and working papers from member universities, filterable by institution." },
  { title: "Publishing under your institution", body: "Articles carry the university's name and department, after its own review and Lens's editorial checks." },
  { title: "Student Research Studio", body: "Students draft papers with their co-authors, ask lecturers to supervise, and chat with their supervisors." },
  { title: "Impact for each author", body: "Reads, likes and industry contact requests for every academic article, in one place." },
  { title: "Researcher identity", body: "ORCID iDs shown on academic articles and linked to each researcher's ORCID record." },
  { title: "Institution Console", body: "Owners and admins invite staff, manage members and supervision, and review articles before they go out." },
];

const sectionHeading = "font-heading text-[28px] leading-[1.25] font-bold tracking-[-0.5px] text-text-main max-[640px]:text-[23px]";

export default function AcademicPage() {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.campus, 1800)}
        badge="Lens Academic · For universities"
        title={
          <>
            Research publishing, <HeroAccent>built for universities</HeroAccent>
          </>
        }
        subtitle="Lens Academic gives universities and research institutions their own verified space on MYHitch Lens. It’s available on request: your institution applies, MYHitch approves it, and it opens for your staff and students."
        actions={
          <>
            <Link href="/academic/request" className="lx-btn lx-btn-sky">
              Request access
            </Link>
            <a href="#how-it-works" className="lx-btn lx-btn-ghost">
              How it works
            </a>
          </>
        }
      />

      <main className="py-15">
        <div className="lx-wrap flex flex-col gap-20 max-[640px]:gap-14">
          {/* About */}
          <section aria-labelledby="academic-about" className="flex flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">About Lens Academic</BadgePill>
              <h2 id="academic-about" className={sectionHeading}>
                A focused space for academic work
              </h2>
              <p className="text-[15.5px] leading-[1.8] text-text-muted">
                Lens Academic is the university space within MYHitch Lens. It isn’t open to everyone: an
                institution requests it, and once MYHitch approves, the institution’s owner turns it on for the
                staff and students they invite.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-5 max-[768px]:grid-cols-1">
              {ABOUT.map(({ icon: Icon, heading, body }) => (
                <div key={heading} className="flex gap-4 rounded-xl border border-line bg-bg-secondary p-6">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-glow text-primary">
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <h3 className="mb-1.5 font-heading text-base font-bold text-text-main">{heading}</h3>
                    <p className="text-sm leading-[1.7] text-text-muted">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* How access works */}
          <section id="how-it-works" aria-labelledby="academic-how" className="flex scroll-mt-28 flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">How access works</BadgePill>
              <h2 id="academic-how" className={sectionHeading}>
                How your university gets access
              </h2>
            </div>
            <ol className="grid grid-cols-4 gap-5 max-[1024px]:grid-cols-2 max-[560px]:grid-cols-1">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex flex-col gap-2 rounded-xl border border-line bg-bg-secondary p-6">
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary font-heading text-sm font-bold text-text-inverse">
                    {i + 1}
                  </span>
                  <h3 className="font-heading text-[15px] font-bold text-text-main">{step.title}</h3>
                  <p className="text-[13.5px] leading-[1.6] text-text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          {/* What members get */}
          <section aria-labelledby="academic-feed" className="flex flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">Inside Lens Academic</BadgePill>
              <h2 id="academic-feed" className={sectionHeading}>
                What your staff and students get
              </h2>
            </div>
            <ul className="grid grid-cols-3 gap-5 max-[1024px]:grid-cols-2 max-[640px]:grid-cols-1">
              {MEMBER_FEATURES.map((f) => (
                <li key={f.title} className="flex flex-col gap-2 rounded-xl border border-line bg-bg-secondary p-6">
                  <h3 className="font-heading text-[15px] font-bold text-text-main">{f.title}</h3>
                  <p className="text-[13.5px] leading-[1.6] text-text-muted">{f.body}</p>
                </li>
              ))}
            </ul>
          </section>

          {/* Call to action */}
          <section className="flex flex-col items-center gap-4 rounded-2xl border border-primary/30 bg-primary-glow px-8 py-12 text-center max-[640px]:px-5">
            <CheckCircleIcon className="size-8 text-primary" />
            <h2 className={sectionHeading}>Bring your university to Lens Academic</h2>
            <p className="max-w-[620px] text-[15px] leading-[1.7] text-text-muted">
              Tell us about your institution. We&apos;ll review the request and let you know as soon as Lens Academic is
              on for your staff and students.
            </p>
            <ButtonLink href="/academic/request">Request access</ButtonLink>
          </section>
        </div>
      </main>
    </div>
  );
}
