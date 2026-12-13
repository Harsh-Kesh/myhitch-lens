import type { Metadata } from "next";

import { listMentors, mentorRequests, myMentorOffer } from "@/lib/research/community";

import { StudioHeader, studioUser } from "../StudioHeader";
import { MentorsClient } from "./MentorsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mentors · Research Studio" };

export default async function MentorsPage() {
  const u = await studioUser();
  const [mentors, offer, requests] = await Promise.all([listMentors(u.userId), myMentorOffer(u.userId), mentorRequests(u.userId)]);
  return (
    <>
      <StudioHeader title="Mentors" subtitle="Staff at your university who offer to guide students on research, writing and careers." />
      <MentorsClient mentors={mentors} offer={offer} requests={requests} hasInstitution={Boolean(u.membership)} />
    </>
  );
}
