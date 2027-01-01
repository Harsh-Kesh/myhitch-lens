import Link from "next/link";

import { BusinessSetup } from "@/app/(portal)/company/magazine-page/BusinessSetup";
import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { PencilIcon } from "@/components/ui/icons";
import type { AuthorMagazineCard } from "@/lib/businessMagazine";
import { cn } from "@/lib/cn";

const BUSINESS_PAGE_STATUS: Record<Extract<AuthorMagazineCard, { kind: "page" }>["status"], string> = {
  new: "Not started",
  draft: "Draft, not sent yet",
  submitted: "With MYHitch for review",
  changes_requested: "MYHitch asked for changes",
  approved: "Approved for the issue",
};

/** Lens Business: the business's own page in the monthly Business magazine, or the one step to set it up. */
export function BusinessMagazineCard({ card }: { card: NonNullable<AuthorMagazineCard> }) {
  return (
    <div className={cn(dashCard, "mb-6 border-primary/40 bg-primary-glow/40")}>
      <h3 className={dashHeading}>
        <PencilIcon className="size-[18px] text-primary" /> Your Business magazine page
        <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-bold text-white">Lens Business</span>
      </h3>
      {card.kind === "page" ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="min-w-0 text-[13px] text-text-muted">
            Up to 4 fully designed pages of your own in the {card.label} MYHitch Lens Business magazine:{" "}
            <span className="font-semibold text-text-main">{BUSINESS_PAGE_STATUS[card.status]}</span>.
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/company" className={buttonClasses("secondary", "sm")}>
              Team &amp; company
            </Link>
            <Link href="/company/magazine" className={buttonClasses("secondary", "sm")}>
              My own magazine
            </Link>
            <Link href="/company/magazine-page" className={buttonClasses("primary", "sm")}>
              {card.canEdit ? "Open the Edit Studio" : "View the page"}
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-6 max-[900px]:grid-cols-1">
          <p className="text-[13px] text-text-muted">
            Every month MYHitch releases the Lens Business magazine, and your business gets up to 4 pages of its own in it. Design them any
            way you like in the Edit Studio: put text and pictures anywhere, drag them around, choose colours and fonts, then send them
            to MYHitch for approval. Set it up once to start.
          </p>
          <BusinessSetup suggestedName={card.suggestedName} compact />
        </div>
      )}
    </div>
  );
}
