import Link from "next/link";

import { BusinessSetup } from "@/app/(portal)/company/magazine/BusinessSetup";
import { ISSUE_STATE } from "@/app/(portal)/company/magazine/status";
import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { BookIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { MagazineCard } from "@/lib/companyMagazine";

/** Lens Business: the business's own magazine and where its newest issue is, or the one step to set the business up. */
export function BusinessMagazineCard({ card }: { card: NonNullable<MagazineCard> }) {
  return (
    <div className={cn(dashCard, "mb-6 border-primary/40 bg-primary-glow/40")}>
      <h3 className={dashHeading}>
        <BookIcon className="size-[18px] text-primary" /> {card.kind === "magazine" && card.name ? card.name : "Your own magazine"}
        <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-bold text-white">Lens Business</span>
      </h3>
      {card.kind === "magazine" ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="min-w-0 text-[13px] text-text-muted">
            {card.latest ? (
              <>
                {card.latest.label} issue: <span className="font-semibold text-text-main">{ISSUE_STATE[card.latest.state].label}</span>.
              </>
            ) : (
              "Make your own monthly magazine: a cover and as many pages as you like. MYHitch checks each issue, then you publish it."
            )}
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/company" className={buttonClasses("secondary", "sm")}>
              Team &amp; company
            </Link>
            <Link href="/company/magazine" className={buttonClasses("primary", "sm")}>
              Open the Magazine Studio
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-6 max-[900px]:grid-cols-1">
          <p className="text-[13px] text-text-muted">
            Lens Business gives your business its own monthly magazine. Design the cover and as many pages as you like in the Magazine
            Studio, or upload a design you already have, then send the issue to MYHitch. Once it&apos;s approved, you publish it. Set
            your business up once to start.
          </p>
          <BusinessSetup suggestedName={card.suggestedName} compact />
        </div>
      )}
    </div>
  );
}
