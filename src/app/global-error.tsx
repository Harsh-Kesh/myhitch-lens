"use client"; // Error boundaries must be Client Components

import "./globals.css";

/** Last resort, when the root layout itself fails: it replaces the whole page, so it brings its own <html> and <body>. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <div className="flex min-h-[100svh] flex-col items-center justify-center gap-4 p-6 text-center">
          <h1 className="text-[26px] font-bold text-text-main">Something went wrong</h1>
          <p className="max-w-[460px] text-[14.5px] leading-relaxed text-text-muted">MYHitch Lens couldn&apos;t load. Please try again in a moment.</p>
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-full bg-navy px-5 py-2.5 text-sm font-semibold text-text-inverse"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
