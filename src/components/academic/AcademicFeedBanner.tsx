import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { GraduationCapIcon } from "@/components/ui/icons";

/**
 * Lens Academic in the feed. Accounts it is on for get a way in; everyone else learns what it is and how to request
 * it (it is never opened without an approved request).
 */
export function AcademicFeedBanner({ enabled, institution }: { enabled: boolean; institution: string | null }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary-glow px-5 py-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-bg-secondary text-primary">
        <GraduationCapIcon className="size-5" />
      </span>
      <div className="min-w-[min(100%,16rem)] flex-1">
        <p className="font-heading text-[15px] font-bold text-text-main">
          Lens Academic{enabled ? "" : " · for universities"}
        </p>
        <p className="text-[13px] leading-[1.5] text-text-muted">
          {enabled
            ? `Research from universities on Lens. On for you through ${institution ?? "your institution"}.`
            : "A verified space for university research, theses and papers. Available on request: your university applies and MYHitch approves it."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {enabled ? (
          <Link href="/lens-academic" className={buttonClasses("primary", "sm")}>
            Open Lens Academic
          </Link>
        ) : (
          <>
            <Link href="/academic" className={buttonClasses("secondary", "sm")}>
              About
            </Link>
            <Link href="/academic/request" className={buttonClasses("primary", "sm")}>
              Request access
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
