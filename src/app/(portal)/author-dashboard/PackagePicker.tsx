"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { startCheckout, switchPlan } from "@/app/(portal)/billing/actions";
import { buttonClasses } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { PLAN_HIGHLIGHTS } from "@/lib/planBenefits";
import type { OfferedPrices } from "@/lib/lensPrices";
import { PLANS, PLAN_CODES, formatAud, yearlySaving, type BillingInterval, type PlanCode } from "@/lib/plans";
import type { ArticleFees } from "@/lib/publishPackages";

/**
 * The four packages on the author's own dashboard, with the current one marked
 * and a button to start checkout for any higher one. People who already pay
 * change plan in the billing portal, so the buttons point there instead.
 */
export function PackagePicker({
  current,
  hasOwnPaidPlan,
  freeSwitch,
  prices,
  fees,
}: {
  current: PlanCode;
  /** The user already has their own active paid subscription (change it in billing, don't buy a second). */
  hasOwnPaidPlan: boolean;
  /** Test mode: the buttons switch plan immediately and take no payment. */
  freeSwitch: boolean;
  /** The prices Lens offers now (lensPrices.ts). */
  prices: OfferedPrices;
  /** Pay per publication: Creator and Professional are bought once per article at these fees, when submitting, not as plans here. */
  fees: ArticleFees | null;
}) {
  const perArticle = fees !== null;
  const router = useRouter();
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<PlanCode | null>(null);
  const [error, setError] = useState<string | null>(null);

  function switchTo(code: PlanCode) {
    setError(null);
    setBusy(code);
    startTransition(async () => {
      const result = await switchPlan(code);
      setBusy(null);
      if ("error" in result) setError(result.error);
      else router.refresh();
    });
  }

  function choose(code: PlanCode) {
    setError(null);
    setBusy(code);
    startTransition(async () => {
      const result = await startCheckout(code, interval);
      if ("url" in result) window.location.assign(result.url);
      else if ("login" in result) window.location.assign("/auth/login");
      else {
        setError(result.error);
        setBusy(null);
      }
    });
  }

  const currentIndex = PLAN_CODES.indexOf(current);
  const bestSaving = Math.max(...PLAN_CODES.map((code) => yearlySaving(prices[code].month, prices[code].year)));

  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h4 className="font-heading text-[14px] font-bold text-text-main">Choose your package</h4>
        <div className={cn("flex items-center gap-1 rounded-full border border-line bg-bg-primary p-1 text-[12px] font-semibold", freeSwitch && "hidden")}>
          {(["month", "year"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setInterval(value)}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1 transition-colors",
                interval === value ? "bg-primary text-text-inverse" : "text-text-muted hover:text-text-main",
              )}
            >
              {value === "month" ? "Monthly" : bestSaving ? `Yearly (save ${bestSaving}%)` : "Yearly"}
            </button>
          ))}
        </div>
      </div>

      {freeSwitch && (
        <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[12px] text-warning">
          Test mode: switching packages here takes no payment, so you can try what each one unlocks.
        </p>
      )}

      <div className="grid grid-cols-4 gap-3 max-[1200px]:grid-cols-2 max-[560px]:grid-cols-1">
        {PLAN_CODES.map((code, index) => {
          const plan = PLANS[code];
          const isCurrent = code === current;
          const cents = interval === "year" ? prices[code].year : prices[code].month;
          const lower = index < currentIndex;

          const perArticleCents = fees && (code === "creator" || code === "professional") ? fees[code] : null;
          let action: React.ReactNode = null;
          if (isCurrent) {
            action = <span className="block rounded-lg bg-primary-glow py-2 text-center text-[12.5px] font-bold text-primary">Current plan</span>;
          } else if (perArticleCents !== null && !lower) {
            action = (
              <Link href="/submit" className={buttonClasses(code === "professional" ? "primary" : "secondary", "sm", "w-full")}>
                Pick it when you submit
              </Link>
            );
          } else if (freeSwitch && !(perArticle && code !== "free" && code !== "business")) {
            action = (
              <button
                type="button"
                disabled={pending}
                onClick={() => switchTo(code)}
                className={buttonClasses(code === "professional" ? "primary" : "secondary", "sm", "w-full")}
              >
                {busy === code ? "Switching…" : `Switch to ${plan.name.replace("Lens ", "")}`}
              </button>
            );
          } else if (code === "free" || lower) {
            action = <span className="block py-2 text-center text-[12px] text-text-muted">Included in your plan</span>;
          } else if (hasOwnPaidPlan) {
            action = (
              <Link href="/billing" className={buttonClasses("secondary", "sm", "w-full")}>
                Change in Manage billing
              </Link>
            );
          } else {
            action = (
              <button
                type="button"
                disabled={pending}
                onClick={() => choose(code)}
                className={buttonClasses(code === "professional" ? "primary" : "secondary", "sm", "w-full")}
              >
                {busy === code ? "Please wait…" : `Choose ${plan.name.replace("Lens ", "")}`}
              </button>
            );
          }

          return (
            <div
              key={code}
              className={cn(
                "flex flex-col rounded-xl border p-4",
                isCurrent ? "border-primary bg-primary-glow/40" : "border-line bg-bg-primary",
              )}
            >
              <p className="font-heading text-[14px] font-bold text-text-main">{plan.name}</p>
              <p className="mt-1 font-heading text-[20px] font-extrabold text-text-main">
                {perArticleCents !== null ? formatAud(perArticleCents) : cents ? formatAud(cents) : "AU$0"}
                <span className="ml-1 text-[11.5px] font-medium text-text-muted">
                  {perArticleCents !== null ? "/ article" : cents ? (interval === "year" ? "/ year" : "/ month") : "forever"}
                </span>
              </p>
              <ul className="my-3 flex flex-1 flex-col gap-1.5 text-[12px] text-text-muted">
                {PLAN_HIGHLIGHTS[code].map((line) => (
                  <li key={line}>✓ {line}</li>
                ))}
              </ul>
              {action}
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-[11px] text-text-muted">
        Choosing a paid package takes you to payment; by continuing you agree to the <Link href="/terms" className="underline">Terms of Service</Link>.
      </p>
      {error && <p className="mt-3 text-[12.5px] text-danger">{error}</p>}
      <p className="mt-3 text-[11.5px] text-text-muted">
        {perArticle
          ? "Creator and Professional are paid once per article, only after MYHitch approves it. Business is a monthly plan."
          : freeSwitch
            ? "Payment is switched off for now."
            : "Paid plans renew automatically and you can cancel any time in Manage billing."}{" "}
        <Link href="/pricing" className="font-semibold text-primary hover:underline">
          Full comparison
        </Link>
      </p>
    </div>
  );
}
