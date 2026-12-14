import { dashCard } from "@/components/ui/DashboardKit";
import { cn } from "@/lib/cn";

/**
 * Shown the moment a dashboard link is clicked, while the server builds the page. It also lets Next.js prefetch
 * the sidebar and this outline ahead of time, so a click never looks like it did nothing.
 */
export default function PortalLoading() {
  const bar = "rounded-md bg-line/70 motion-safe:animate-pulse";
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-7">
      <span className="sr-only">Loading…</span>
      <div className={dashCard}>
        <div className={cn(bar, "h-7 w-56 max-w-[70%]")} />
        <div className={cn(bar, "mt-3 h-4 w-96 max-w-[90%]")} />
      </div>
      <div className="grid grid-cols-3 gap-4 max-[560px]:grid-cols-1">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn(dashCard, "flex items-center gap-4")}>
            <div className={cn(bar, "size-10 shrink-0 rounded-lg")} />
            <div className="flex-1">
              <div className={cn(bar, "h-5 w-16")} />
              <div className={cn(bar, "mt-2 h-3 w-24")} />
            </div>
          </div>
        ))}
      </div>
      <div className={dashCard}>
        <div className={cn(bar, "h-5 w-44")} />
        <div className="mt-5 flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(bar, "h-14 w-full rounded-lg")} />
          ))}
        </div>
      </div>
    </div>
  );
}
