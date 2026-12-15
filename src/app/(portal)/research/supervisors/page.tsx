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
  const [lecturers, mine, papers] = student
    ? await Promise.all([listLecturers(u.userId), mySupervisions(u.userId), papersForSupervision(u.userId)])
    : [[], { asStudent: [], asLecturer: [] }, []];

  return (
    <>
      <StudioHeader
        title="Supervisors"
        subtitle="Ask a lecturer at your university to supervise your research. Once they accept, you can chat with them live here."
      />
      {!student ? (
        <Muted>Finding a supervisor is for students of a university on Lens Academic. Lecturers answer requests on the Supervising page.</Muted>
      ) : (
        <div className="grid gap-5">
          <StudentRequests items={mine.asStudent} />
          <FindSupervisor lecturers={lecturers} papers={papers} />
        </div>
      )}
    </>
  );
}
