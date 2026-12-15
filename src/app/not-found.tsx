import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui/Button";

export const metadata: Metadata = { title: "Page not found" };

/** Shown for any address that doesn't exist, and wherever a page calls notFound(). */
export default function NotFound() {
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-text-muted">404</p>
      <h1 className="font-heading text-[26px] font-bold text-text-main">We couldn&apos;t find that page</h1>
      <p className="max-w-[460px] text-[14.5px] leading-relaxed text-text-muted">
        The link may be old, or the article may have been moved or taken down.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <ButtonLink href="/">Go to the home page</ButtonLink>
        <ButtonLink href="/explore" variant="secondary">
          Explore articles
        </ButtonLink>
      </div>
    </div>
  );
}
