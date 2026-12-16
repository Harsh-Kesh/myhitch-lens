import type { ReactNode } from "react";

import { BookIcon, BriefcaseIcon, CheckIcon, CreditCardIcon, SendIcon, ShieldIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";

/** What Lens is actually connected to. Informational: these are set up by the Lens team, not switched per browser. */

const icon = "size-8 text-primary";

const CONNECTIONS: { name: string; icon: ReactNode; desc: string }[] = [
  {
    name: "MYHitch account sign-in",
    icon: <CheckIcon className={icon} />,
    desc: "Sign in to Lens with your MYHitch account. Your Lens account is linked to it the first time you do.",
  },
  {
    name: "MYHitch business hub",
    icon: <BriefcaseIcon className={icon} />,
    desc: "Approved MYHitch businesses open Lens from the hub as a company account, with their team and company articles.",
  },
  {
    name: "NexBoard Article Exchange",
    icon: <SendIcon className={icon} />,
    desc: "Articles that pass Lens review can be offered to NexBoard publishers through the Article Exchange.",
  },
  {
    name: "Originality checks",
    icon: <ShieldIcon className={icon} />,
    desc: "Submissions are checked for plagiarism and AI-generated text, and editors see the results before publishing.",
  },
  {
    name: "Scholarly records",
    icon: <BookIcon className={icon} />,
    desc: "Lens Academic uses the ROR registry for institutions, and the Research Studio looks up references by DOI and ISBN.",
  },
  {
    name: "Payments",
    icon: <CreditCardIcon className={icon} />,
    desc: "Plans and billing are handled by Stripe. Lens never sees or stores card details.",
  },
];

export default function IntegrationsPage() {
  return (
    <>
      <ViewHeader title="MYHitch Lens Integrations" subtitle="The services Lens works with. The Lens team sets these up; there's nothing to switch on here." />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5">
        {CONNECTIONS.map((c) => (
          <div key={c.name} className="flex flex-col items-start gap-3 rounded-xl border border-line bg-bg-secondary p-6 text-left max-[480px]:p-5">
            <span className="mb-1 inline-flex items-center justify-center">{c.icon}</span>
            <span className="text-base font-bold">{c.name}</span>
            <p className="flex-1 text-xs leading-[1.5] text-text-muted">{c.desc}</p>
          </div>
        ))}
      </div>
    </>
  );
}
