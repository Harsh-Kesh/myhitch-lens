"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { fmtDate, type Tone } from "./tones";

export { fmtDate, fmtSize, scoreTone, STATUS_TONE, type Tone } from "./tones";

/** Small shared pieces for the Research Studio's client components. */

export type Result = { ok: true } | { ok: false; error: string };

/**
 * Run a server action with a pending flag and an error message; refreshes the page's server data on success unless
 * told not to. Returns the action's result so callers can read extra fields.
 */
export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = useCallback(
    <T extends Result>(fn: () => Promise<T>, opts: { refresh?: boolean; done?: string; onOk?: (r: Extract<T, { ok: true }>) => void } = {}) =>
      new Promise<T | null>((resolve) => {
        setError(null);
        setNotice(null);
        start(async () => {
          try {
            const r = await fn();
            if (!r.ok) {
              setError(r.error);
              resolve(r);
              return;
            }
            if (opts.done) setNotice(opts.done);
            opts.onOk?.(r as Extract<T, { ok: true }>);
            if (opts.refresh !== false) router.refresh();
            resolve(r);
          } catch {
            setError("Something went wrong. Please try again.");
            resolve(null);
          }
        });
      }),
    [router],
  );
  return { run, pending, error, notice, setError, setNotice };
}

export function Alert({ error, notice }: { error?: string | null; notice?: string | null }) {
  if (error) return <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-[rgba(220,38,38,0.06)] px-3 py-2 text-[13px] text-danger">{error}</p>;
  if (notice) return <p role="status" className="mt-3 rounded-lg border border-success/30 bg-[rgba(22,163,74,0.07)] px-3 py-2 text-[13px] text-success">{notice}</p>;
  return null;
}

const TONES: Record<Tone, string> = {
  good: "bg-[rgba(22,163,74,0.1)] text-success",
  warn: "bg-[rgba(217,119,6,0.12)] text-warning",
  bad: "bg-[rgba(220,38,38,0.1)] text-danger",
  info: "bg-primary-glow text-primary",
  muted: "bg-bg-tertiary text-text-muted",
};

export function Pill({ tone = "muted", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap", TONES[tone], className)}>{children}</span>;
}

/** A titled block inside a workspace tab. */
export function Panel({ title, actions, children, className }: { title: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-line/60 bg-bg-secondary p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-[15px] font-semibold text-text-main">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[13px] leading-relaxed text-text-muted", className)}>{children}</p>;
}

/** The monthly AI allowance as a bar. */
export function AllowanceMeter({ used, limit, label, resetsAt }: { used: number; limit: number; label: string; resetsAt: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12.5px]">
        <span className="font-semibold text-text-main">AI uses this month</span>
        <span className="text-text-muted">
          {used} of {limit}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-bg-tertiary">
        <div className={cn("h-full rounded-full", pct >= 90 ? "bg-danger" : pct >= 70 ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-[11.5px] text-text-muted">
        {label} · resets {fmtDate(resetsAt)}
      </p>
    </div>
  );
}
