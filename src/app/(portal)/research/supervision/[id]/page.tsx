import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { conversationFor } from "@/lib/research/supervision";

import { StudioHeader, studioUser } from "../../StudioHeader";
import { ChatClient } from "./ChatClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Supervision chat · Research Studio" };

/** The live chat between a student and the lecturer supervising them; only the two of them can open it. */
export default async function SupervisionChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await studioUser();
  const c = await conversationFor(u.userId, id);
  if (!c) notFound();
  const other = c.side === "student" ? c.lecturerName : c.studentName;
  const back = c.side === "student" ? { href: "/research/supervisors", label: "Supervisors" } : { href: "/research/supervising", label: "Supervising" };

  return (
    <>
      <StudioHeader
        title={`Chat with ${other}`}
        subtitle={c.side === "student" ? "Your supervisor. Messages arrive here live." : "A student you supervise. Messages arrive here live."}
        actions={
          <Link href={back.href} className="text-[13px] font-semibold text-primary">
            ← {back.label}
          </Link>
        }
      />
      <ChatClient
        requestId={c.item.id}
        initial={c.messages}
        initialOpen={c.open}
        initialStatus={c.item.status}
        otherName={other}
        request={{ from: c.studentName, topic: c.item.topic, message: c.item.message, createdAt: c.item.createdAt, paper: c.item.paper }}
      />
    </>
  );
}
