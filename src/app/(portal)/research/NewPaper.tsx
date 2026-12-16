"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { PAPER_TEMPLATES } from "@/lib/research/templates";

import { createPaperAction } from "./actions";
import { Alert, useAction } from "./ui";

/** Start a paper from one of the templates. */
export function NewPaper() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState(PAPER_TEMPLATES[0].id);
  const [title, setTitle] = useState("");
  const act = useAction();

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} size="lg">
        + New paper
      </Button>
    );
  }
  const chosen = PAPER_TEMPLATES.find((t) => t.id === templateId)!;
  return (
    <section className="rounded-xl border border-line/60 bg-bg-secondary p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-heading text-[16px] font-semibold text-text-main">Start a paper</h3>
        <button type="button" className="text-[12.5px] font-semibold text-text-muted hover:text-text-main" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 max-[1000px]:grid-cols-2 max-[640px]:grid-cols-1" role="radiogroup" aria-label="Template">
        {PAPER_TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={templateId === t.id}
            onClick={() => setTemplateId(t.id)}
            className={cn("rounded-lg border p-3 text-left transition-colors", templateId === t.id ? "border-primary bg-primary-glow" : "border-line hover:border-primary/50")}
          >
            <span className={cn("block text-[13.5px] font-semibold", templateId === t.id ? "text-primary" : "text-text-main")}>{t.name}</span>
            <span className="mt-0.5 block text-[12px] leading-snug text-text-muted">{t.summary}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-text-muted">
        Sections: {chosen.sections.map((s) => s.heading).join(" · ")} · abstract up to {chosen.abstractMaxWords} words
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => createPaperAction(templateId, title), { refresh: false, onOk: (r) => router.push(`/research/${r.id}`) });
        }}
      >
        <input className={cn(formControl, "min-w-[240px] flex-1")} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} placeholder="Working title (you can change it later)" />
        <Button type="submit" disabled={act.pending}>
          {act.pending ? "Creating…" : "Create paper"}
        </Button>
      </form>
      <Alert error={act.error} />
    </section>
  );
}
