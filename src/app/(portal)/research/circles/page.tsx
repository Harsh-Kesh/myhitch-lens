import type { Metadata } from "next";

import { myCircles } from "@/lib/research/community";

import { StudioHeader, studioUser } from "../StudioHeader";
import { CirclesClient } from "./CirclesClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Review circles · Research Studio" };

export default async function CirclesPage() {
  const u = await studioUser();
  const circles = await myCircles(u.userId);
  return (
    <>
      <StudioHeader title="Peer review circles" subtitle="Small groups of classmates who review each other's drafts with a short rubric. Helpful reviews earn Contributor Score points." />
      <CirclesClient circles={circles} me={u.userId} hasInstitution={Boolean(u.membership)} />
    </>
  );
}
