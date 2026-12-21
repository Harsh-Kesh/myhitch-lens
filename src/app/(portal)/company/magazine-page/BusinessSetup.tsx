"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { formControlSm } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

import { setUpMagazineBusiness } from "./actions";

/**
 * One step for a Lens Business subscriber who has no company yet (they bought Business from their own dashboard):
 * name the business their magazine page belongs to, then go on to the Edit Studio.
 */
export function BusinessSetup({ suggestedName, compact = false }: { suggestedName: string; compact?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(suggestedName);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await setUpMagazineBusiness(name);
      if ("error" in res) return setError(res.error);
      router.push("/company/magazine-page");
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className={cn("flex flex-col gap-2", !compact && "mx-auto max-w-[460px]")}>
      <label className="flex flex-col gap-1 text-left">
        <span className="text-[11px] font-semibold text-text-muted uppercase">Your business&apos;s name (shown on your page)</span>
        <input className={formControlSm} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Harbour Logistics" required />
      </label>
      {error && <span className="text-[12px] text-danger">{error}</span>}
      <Button type="submit" size="sm" disabled={isPending || name.trim().length < 2} className="self-start">
        {isPending ? "Setting up…" : "Set up my magazine page"}
      </Button>
      <span className="text-[11.5px] text-text-muted">Your author account, articles and earnings stay exactly as they are.</span>
    </form>
  );
}
