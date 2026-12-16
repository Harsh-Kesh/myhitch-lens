import { GraduationCapIcon } from "@/components/ui/icons";

/** The Student badge: a verified student of a Lens Academic institution. */
export function StudentBadge({ institution }: { institution: string }) {
  return (
    <span title={`Verified student of ${institution}`} className="inline-flex items-center gap-1.5 rounded-full bg-primary-glow px-3 py-1 text-[12px] font-semibold text-primary">
      <GraduationCapIcon className="size-[14px]" />
      Student · {institution}
    </span>
  );
}
