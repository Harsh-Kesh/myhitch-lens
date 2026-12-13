import type { Metadata } from "next";

import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { CalendarIcon, CheckCircleIcon, FileTextIcon, UsersGroupIcon } from "@/components/ui/icons";
import { listMyPapers } from "@/lib/research/papers";

import { PaperList } from "../PaperList";
import { StudioHeader, studioUser } from "../StudioHeader";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Supervising · Research Studio" };

/** Milliseconds since the epoch, `days` from now. */
function daysFromNow(days: number): number {
  return Date.now() + days * 24 * 3600_000;
}

/** A supervisor's papers: what is waiting for review, what's due soon, and everything else. */
export default async function SupervisingPage() {
  const u = await studioUser();
  const { supervising } = await listMyPapers(u.userId);
  const waiting = supervising.filter((p) => p.status === "in_review");
  const soon = daysFromNow(14);
  const dueSoon = supervising.filter((p) => p.dueAt && new Date(p.dueAt).getTime() < soon && p.status !== "sent");
  const students = new Set(supervising.map((p) => p.ownerName)).size;

  return (
    <>
      <StudioHeader title="Supervising" subtitle="Papers you supervise: review, comment, suggest edits, set due dates and approve. You see the same health report as your students." />
      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <StatChip accent icon={<CheckCircleIcon className="size-5" />} value={waiting.length} label="Waiting for you" />
        <StatChip icon={<CalendarIcon className="size-5" />} value={dueSoon.length} label="Due in 14 days" />
        <StatChip icon={<FileTextIcon className="size-5" />} value={supervising.length} label="Papers" />
        <StatChip icon={<UsersGroupIcon className="size-5" />} value={students} label="Students" />
      </div>
      <div className="grid gap-5">
        <section className={dashCard}>
          <h3 className={dashHeading}>Waiting for your review</h3>
          <PaperList papers={waiting} showOwner showRole empty="Nothing is waiting for you." />
        </section>
        <section className={dashCard}>
          <h3 className={dashHeading}>All papers you supervise</h3>
          <PaperList papers={supervising} showOwner showRole empty="No student has added you as a supervisor yet. Students add you from their paper's People tab." />
        </section>
      </div>
    </>
  );
}
