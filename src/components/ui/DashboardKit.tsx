import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Shared card + heading skins so every dashboard reads as one system. Berry-style (MIT, CodedThemes): flat white
 * cards with a 12px radius on the portal's tinted canvas, in the Lens theme.
 */
export const dashCard =
  "rounded-xl border border-line/60 bg-bg-secondary p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-[480px]:p-5";

export const dashHeading =
  "mb-4 flex items-center gap-2 font-heading text-[16px] font-semibold text-text-main";

/**
 * Metric tile used in the stat row atop each dashboard. The accent tile is Berry's filled card: the primary colour
 * with the two soft circles in its corner; the others are white with a tinted icon.
 */
export function StatChip({
  icon,
  value,
  label,
  accent = false,
}: {
  icon: ReactNode;
  value: ReactNode;
  label: string;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex items-center gap-3.5 overflow-hidden rounded-xl px-5 py-4",
        accent
          ? "bg-primary text-text-inverse before:absolute before:-top-[110px] before:-right-[10px] before:size-[170px] before:rounded-full before:bg-primary-deep before:opacity-60 after:absolute after:-top-[70px] after:-right-[80px] after:size-[170px] after:rounded-full after:bg-primary-deep"
          : "border border-line/60 bg-bg-secondary shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
      )}
    >
      <span
        className={cn(
          "relative z-1 flex size-11 shrink-0 items-center justify-center rounded-lg",
          accent ? "bg-primary-deep text-text-inverse" : "bg-primary-glow text-primary",
        )}
      >
        {icon}
      </span>
      <div className="relative z-1 min-w-0 leading-tight">
        <span className={cn("block truncate font-heading text-[22px] font-semibold", accent ? "text-text-inverse" : "text-text-main")}>
          {value}
        </span>
        <span className={cn("text-[11.5px] font-medium uppercase", accent ? "text-white/80" : "text-text-muted")}>{label}</span>
      </div>
    </div>
  );
}

/** Friendly placeholder for empty lists. */
export function EmptyState({ text, cta }: { text: string; cta?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-canvas/60 px-4 py-8 text-center">
      <p className="text-[13px] text-text-muted">{text}</p>
      {cta}
    </div>
  );
}
