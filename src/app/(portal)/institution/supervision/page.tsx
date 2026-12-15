import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { CheckCircleIcon, ClockIcon, GraduationCapIcon } from "@/components/ui/icons";
import { institutionSupervisions } from "@/lib/research/supervisionAdmin";

import { requirePage } from "../context";
import { SupervisionTable } from "./SupervisionTable";

export const dynamic = "force-dynamic";

/** Owners and admins: who supervises whom, with End and Reassign (lib/research/supervisionAdmin.ts). */
export default async function InstitutionSupervisionPage() {
  const m = await requirePage("manage_members");
  const { rows, lecturers } = await institutionSupervisions(m.institution.id);
  const running = rows.filter((r) => r.status === "accepted");
  const waiting = rows.filter((r) => r.status === "pending");
  const ended = rows.filter((r) => r.status === "ended");
  const supervisingLecturers = new Set(running.map((r) => r.lecturerId)).size;

  return (
    <>
      <div className="mb-6 grid grid-cols-3 gap-4 max-[560px]:grid-cols-1">
        <StatChip icon={<CheckCircleIcon className="size-4" />} value={running.length} label="Running supervisions" />
        <StatChip icon={<ClockIcon className="size-4" />} value={waiting.length} label="Waiting for a lecturer" />
        <StatChip icon={<GraduationCapIcon className="size-4" />} value={supervisingLecturers} label="Lecturers supervising" />
      </div>

      <div className={dashCard}>
        <h3 className={dashHeading}>Running</h3>
        <SupervisionTable rows={running} lecturers={lecturers} empty="No running supervisions yet." />
      </div>
      <div className={dashCard + " mt-6"}>
        <h3 className={dashHeading}>Waiting for the lecturer&apos;s answer</h3>
        <SupervisionTable rows={waiting} lecturers={lecturers} empty="No requests are waiting." />
      </div>
      {ended.length > 0 && (
        <div className={dashCard + " mt-6"}>
          <h3 className={dashHeading}>Ended in the last 90 days</h3>
          <SupervisionTable rows={ended} lecturers={lecturers} empty="" readOnly />
        </div>
      )}
      <p className="mt-4 text-[12px] text-text-muted">
        Ending a supervision takes the lecturer off the student&apos;s paper; the chat stays readable for both. Reassigning
        starts a running supervision with the new lecturer straight away. Everyone involved gets a notification.
      </p>
    </>
  );
}
