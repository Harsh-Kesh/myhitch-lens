import type { Metadata } from "next";

import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { CalendarIcon, CheckCircleIcon, FileTextIcon, UsersGroupIcon } from "@/components/ui/icons";
import { listMyPapers } from "@/lib/research/papers";
import { mySupervisions, mySupervisorProfile } from "@/lib/research/supervision";

import { PaperList } from "../PaperList";
import { StudioHeader, studioUser } from "../StudioHeader";
import { LecturerRequests, LecturerStudents, SupervisorProfilePanel } from "../supervisors/SupervisionClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Supervising · Research Studio" };

/** Milliseconds since the epoch, `days` from now. */
function daysFromNow(days: number): number {
  return Date.now() + days * 24 * 3600_000;
}

/**
 * A supervisor's page. Lecturers first see their supervisor profile, students' requests to answer, and the students
 * they supervise with their chats; then, for everyone who supervises, the papers waiting for review and due soon.
 */
export default async function SupervisingPage() {
  const u = await studioUser();
  const [{ supervising }, profile, mine] = await Promise.all([listMyPapers(u.userId), mySupervisorProfile(u.userId), mySupervisions(u.userId)]);
  const waiting = supervising.filter((p) => p.status === "in_review");
  const soon = daysFromNow(14);
  const dueSoon = supervising.filter((p) => p.dueAt && new Date(p.dueAt).getTime() < soon && p.status !== "sent");
  const requests = mine.asLecturer.filter((i) => i.status === "pending").length;
  const students = new Set([...supervising.map((p) => p.ownerName), ...mine.asLecturer.filter((i) => i.status === "accepted").map((i) => i.otherName)]).size;
  const lecturerView = profile.isLecturer || mine.asLecturer.length > 0;

  return (
    <>
      <StudioHeader title="Supervising" subtitle="Students' requests to you, your chats with the students you supervise, and the papers you review, comment on and approve." />
      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <StatChip accent icon={<CheckCircleIcon className="size-5" />} value={waiting.length + requests} label="Waiting for you" />
        <StatChip icon={<CalendarIcon className="size-5" />} value={dueSoon.length} label="Due in 14 days" />
        <StatChip icon={<FileTextIcon className="size-5" />} value={supervising.length} label="Papers" />
        <StatChip icon={<UsersGroupIcon className="size-5" />} value={students} label="Students" />
      </div>
      <div className="grid gap-5">
        {lecturerView && (
          <>
            <LecturerRequests items={mine.asLecturer} />
            <LecturerStudents items={mine.asLecturer} />
          </>
        )}
        {profile.isLecturer && <SupervisorProfilePanel profile={profile} />}
        <section className={dashCard}>
          <h3 className={dashHeading}>Papers waiting for your review</h3>
          <PaperList papers={waiting} showOwner showRole empty="Nothing is waiting for you." />
        </section>
        <section className={dashCard}>
          <h3 className={dashHeading}>All papers you supervise</h3>
          <PaperList
            papers={supervising}
            showOwner
            showRole
            empty={
              profile.isLecturer
                ? "No papers yet. When you accept a student's request for a paper, it shows here."
                : "No student has added you as a supervisor yet. Students add you from their paper's People tab."
            }
          />
        </section>
      </div>
    </>
  );
}
