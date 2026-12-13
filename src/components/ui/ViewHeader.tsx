import type { ReactNode } from "react";

/** `.view-header` + `.view-title` + `.view-subtitle`: the page title, as a white Berry-style card on the portal canvas. */
export function ViewHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line/60 bg-bg-secondary px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-[640px]:flex-col max-[640px]:items-stretch max-[640px]:px-4 max-[640px]:py-4">
      <div className="min-w-0">
        <h2 className="mb-1 font-heading text-[24px] leading-[1.25] font-semibold tracking-[-0.3px] text-text-main max-[640px]:text-[20px]">
          {title}
        </h2>
        <p className="text-[13.5px] text-text-muted">{subtitle}</p>
      </div>
      {actions}
    </div>
  );
}
