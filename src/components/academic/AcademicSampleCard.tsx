import { GraduationCapIcon } from "@/components/ui/icons";
import type { AcademicSample } from "@/lib/academicMock";

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** One Lens Academic article card. Sample content for now (see lib/academicMock.ts). */
export function AcademicSampleCard({ item }: { item: AcademicSample }) {
  return (
    <article className="flex h-full flex-col gap-3 rounded-xl border border-line bg-bg-secondary p-5 transition-colors duration-200 hover:border-line-hover">
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-[0.5px] uppercase">
        <span className="rounded-full bg-primary-glow px-2.5 py-1 text-primary">{item.kind}</span>
        <span className="text-text-muted">{item.field}</span>
        {item.openToIndustry && (
          <span className="rounded-full border border-line px-2.5 py-1 text-text-muted normal-case tracking-normal">
            Open to industry
          </span>
        )}
      </div>
      <h3 className="font-heading text-[16.5px] leading-[1.35] font-bold text-text-main">{item.title}</h3>
      <p className="text-[13.5px] leading-[1.6] text-text-muted">{item.abstract}</p>
      <div className="mt-auto flex items-start gap-2.5 border-t border-line pt-3">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-glow text-primary">
          <GraduationCapIcon className="size-3.5" />
        </span>
        <div className="min-w-0 text-[12.5px] leading-[1.5]">
          <p className="font-semibold text-text-main">
            {item.author} <span className="font-normal text-text-muted">· {item.authorRole}</span>
          </p>
          <p className="text-text-muted">
            {item.department}, {item.institution}
          </p>
          <p className="text-text-muted">
            {DATE.format(new Date(`${item.published}T00:00:00Z`))} · {item.readMin} min read · {item.citations} citations
          </p>
        </div>
      </div>
    </article>
  );
}
