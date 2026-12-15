"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

import { Button, ButtonLink } from "@/components/ui/Button";

/**
 * Shown when a page fails to load. Never shows the error itself: a server
 * error reaches the browser only as a generic message and a digest, which is
 * shown so support can match it to the server log.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-heading text-[26px] font-bold text-text-main">Something went wrong</h1>
      <p className="max-w-[460px] text-[14.5px] leading-relaxed text-text-muted">
        This page couldn&apos;t load. Try again, and if it keeps happening, let us know.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink href="/" variant="secondary">
          Go to the home page
        </ButtonLink>
      </div>
      {digest ? <p className="text-[12px] text-text-muted">Reference: {digest}</p> : null}
    </div>
  );
}
