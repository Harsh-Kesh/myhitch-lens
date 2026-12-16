import { notFound } from "next/navigation";

import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const dynamic = "force-dynamic";

/** Every other legal document MYHitch NexBoard sends (cookie policy, acceptable use, creator agreement, ...), by its type. */
export default async function LegalTypePage({ params, searchParams }: { params: Promise<{ type: string }>; searchParams: Promise<{ version?: string }> }) {
  const { type } = await params;
  if (!/^[a-z0-9][a-z0-9_]{0,59}$/.test(type)) notFound();
  return <LegalDocPage type={type} title={type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())} query={searchParams} />;
}
