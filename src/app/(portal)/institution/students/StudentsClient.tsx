"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

import { setAwardAction, setStudentAllowanceAction } from "../../research/actions";
import { Alert, useAction } from "../../research/ui";

export function AllowanceForm({ value, canEdit }: { value: number; canEdit: boolean }) {
  const [n, setN] = useState(String(value));
  const act = useAction();
  if (!canEdit) return <p className="text-[13px] text-text-main">{value} AI uses per student a month.</p>;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(() => setStudentAllowanceAction(Number(n)), { done: "Saved." });
      }}
    >
      <input type="number" min={0} max={1000} className={cn(formControl, "w-28 py-1.5")} value={n} onChange={(e) => setN(e.target.value)} aria-label="AI uses per student per month" />
      <span className="text-[12.5px] text-text-muted">per student / month</span>
      <Button size="sm" type="submit" disabled={act.pending}>
        Save
      </Button>
      <Alert error={act.error} notice={act.notice} />
    </form>
  );
}

/** Give (or clear) an award such as "Best student paper 2026". */
export function AwardButton({ paperId }: { paperId: string }) {
  const act = useAction();
  return (
    <>
      <button
        type="button"
        className="text-[12px] font-semibold whitespace-nowrap text-primary"
        disabled={act.pending}
        onClick={() => {
          const award = window.prompt(`Award name, e.g. "Best student paper ${new Date().getFullYear()}" (leave empty to clear)`);
          if (award !== null) void act.run(() => setAwardAction(paperId, award), { done: award.trim() ? "Awarded." : "Cleared." });
        }}
      >
        ★ Award
      </button>
      {act.error && <span className="block text-[11px] text-danger">{act.error}</span>}
    </>
  );
}
