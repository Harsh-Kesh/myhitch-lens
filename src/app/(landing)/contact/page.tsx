"use client";

import { useState, useTransition, type FormEvent } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { Button } from "@/components/ui/Button";
import { formControl, FormGroup, workspacePanel } from "@/components/ui/Form";
import { MailIcon } from "@/components/ui/icons";
import { HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";

import { sendContactMessage } from "./actions";

/** Values match CONTACT_TOPICS in ./actions. */
const TOPICS = [
  { value: "vetting", label: "Author verification" },
  { value: "corporate", label: "Company accounts & API access" },
  { value: "support", label: "Policy & dispute support" },
  { value: "general", label: "Partnerships & general" },
];

/** Info panel heading shared by the cards in the right column. */
const infoHeading = "m-0 flex items-center gap-2 font-heading text-base font-bold";

export default function ContactPage() {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState(TOPICS[0].value);
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await sendContactMessage({ name, email, topic, message, website }).catch(() => ({ ok: false as const, error: "Your message couldn't be sent. Please try again." }));
      if (res.ok) setSent(true);
      else setError(res.error);
    });
  }

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.contact, 1800)}
        badge="Get in touch"
        title={
          <>
            Contact the <HeroAccent>MYHitch Lens team</HeroAccent>
          </>
        }
        subtitle="Questions about author verification, company accounts and API access, our policies or partnerships? Send us a message."
      />

      <main className="py-15">
        <div className="lx-wrap">
          <div className="flex flex-wrap gap-10 max-[768px]:gap-6">
            {/* Section 1: Form Column. The columns wrap at their preferred
                widths but stay shrinkable, so neither one forces a horizontal
                scroll on a narrow phone. */}
            <div className="min-w-0 flex-[1.2_1_320px]">
              {sent ? (
                <div className={cn(workspacePanel, "flex flex-col gap-2")} role="status">
                  <h2 className="m-0 font-heading text-lg font-bold text-text-main">Thanks, your message was sent.</h2>
                  <p className="m-0 text-sm text-text-muted">We&apos;ll reply to {email}.</p>
                </div>
              ) : (
              <form
                onSubmit={handleSubmit}
                className={cn(workspacePanel, "flex flex-col gap-4")}
              >
                {/* Hidden from people; bots fill it in. */}
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={(event) => setWebsite(event.target.value)} />
                <FormGroup label="Full name" htmlFor="contactName">
                  <input
                    id="contactName"
                    type="text"
                    className={formControl}
                    placeholder="Sarah Chen"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </FormGroup>

                <FormGroup label="Email" htmlFor="contactEmail">
                  <input
                    id="contactEmail"
                    type="email"
                    className={formControl}
                    placeholder="sarah@chenlabs.org"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </FormGroup>

                <FormGroup label="Enquiry type" htmlFor="contactTopic">
                  <select
                    id="contactTopic"
                    className={formControl}
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                  >
                    {TOPICS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </FormGroup>

                <FormGroup label="Your message" htmlFor="contactMessage">
                  <textarea
                    id="contactMessage"
                    rows={5}
                    className={formControl}
                    placeholder="Detail your query..."
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    required
                  />
                </FormGroup>

                {error && (
                  <p role="alert" className="m-0 text-sm text-danger">
                    {error}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={pending}>
                  {pending ? "Sending…" : "Send message"}
                </Button>
              </form>
              )}
            </div>

            {/* Section 2: Contact Info Column */}
            <div className="flex min-w-0 flex-[0.8_1_300px] flex-col gap-6">
              <div
                className={cn(workspacePanel, "flex flex-col gap-3 p-6 text-left")}
              >
                <h4 className={cn(infoHeading, "text-text-main")}>
                  <MailIcon className="size-[18px] text-primary" />
                  How we reply
                </h4>
                <p className="m-0 text-sm leading-[1.6] text-text-muted">
                  Your message goes straight to the MYHitch Lens team, and we’ll reply by email. Have a Lens account?
                  Find help with reports, appeals and your articles in your dashboard.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
