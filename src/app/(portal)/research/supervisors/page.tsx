import type { Metadata } from "next";

import { listLecturers, mySupervisions, papersForSupervision } from "@/lib/research/supervision";

import { StudioHeader, studioUser } from "../StudioHeader";
import { Muted } from "../ui";
import { FindSupervisor, StudentRequests } from "./SupervisionClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Supervisors · Research Studio" };

/** Students: find a lecturer to supervise them, follow their requests, and open the chat once accepted. */
export default async function SupervisorsPage() {
  const u = await studioUser();
  const student = u.membership?.role === "student";
  // Requests made as a student stay listed for any current member, even after their role changes (say, a student who
  // becomes staff): the chats still open for them while they belong to the university. Only students can ask for more.
  const [lecturers, mine, papers] = await Promise.all([
    student ? listLecturers(u.userId) : Promise.resolve([]),
    u.membership ? mySupervisions(u.userId) : Promise.resolve({ asStudent: [], asLecturer: [] }),
    student ? papersForSupervision(u.userId) : Promise.resolve([]),
  ]);

  return (
    <>
      <StudioHeader
        title="Supervisors"
        subtitle="Ask a lecturer at your university to supervise your research. Once they accept, you can chat with them live here."
      />
      {!student ? (
        <div className="grid gap-5">
          {mine.asStudent.length > 0 && <StudentRequests items={mine.asStudent} />}
          <Muted>Finding a supervisor is for students of a university on Lens Academic. Lecturers answer requests on the Supervising page.</Muted>
        </div>
      ) : (
        <div className="grid gap-5">
          <StudentRequests items={mine.asStudent} />
          <FindSupervisor lecturers={lecturers} papers={papers} />
        </div>
      )}
    </>
  );
}
