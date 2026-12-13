import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { challengeEntries, eventsFor } from "@/lib/research/community";

import { StudioHeader, studioUser } from "../StudioHeader";
import { EventsClient } from "./EventsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Webinars & challenges · Research Studio" };

export default async function EventsPage() {
  const u = await studioUser();
  const [events, papers] = await Promise.all([eventsFor(u.userId, { includePast: true }), prisma.researchPaper.findMany({ where: { ownerId: u.userId }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 100 })]);
  const role = u.membership?.role;
  const canCreate = role === "owner" || role === "admin" || role === "editor";
  const isAdmin = u.role === "admin";
  const entries: Record<string, { name: string; paperTitle: string | null; enteredAt: string }[]> = {};
  if ((u.membership && role !== "student") || isAdmin) {
    for (const e of events.filter((x) => x.kind === "challenge")) {
      const list = await challengeEntries(u.userId, e.id);
      if (list) entries[e.id] = list;
    }
  }
  return (
    <>
      <StudioHeader title="Webinars, workshops & challenges" subtitle="Learn from your university and MYHitch, and enter research challenges with your papers." />
      <EventsClient events={events} papers={papers.map((p) => ({ id: p.id, title: p.title || "Untitled paper" }))} canCreate={canCreate} isAdmin={isAdmin} entries={entries} institution={u.membership?.institution.name ?? null} />
    </>
  );
}
