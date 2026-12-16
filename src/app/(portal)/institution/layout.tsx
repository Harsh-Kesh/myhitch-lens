import type { ReactNode } from "react";

import { ViewHeader } from "@/components/ui/ViewHeader";
import { roleCan, ROLE_LABELS, STATUS_LABELS } from "@/lib/institutionRules";

import { ConsoleTabs, Pill } from "./ConsoleClient";
import { CONSOLE_TABS, consoleContext } from "./context";

export const dynamic = "force-dynamic";

/**
 * The Institution Console (plan section 2): a university's own workspace inside Lens. Owners and admins run the
 * institution here; department editors see their review queue. Access comes from InstitutionMember, not User.role.
 */
export default async function InstitutionLayout({ children }: { children: ReactNode }) {
  const { membership } = await consoleContext();
  const inst = membership?.institution;
  const consoleRole = membership && roleCan(membership.role, "view_console");

  return (
    <>
      <ViewHeader
        title={inst ? inst.name : "Institution Console"}
        subtitle={
          inst
            ? `Lens Academic · you are ${ROLE_LABELS[membership.role]}${consoleRole ? "" : " (the console is for owners, admins and editors)"}`
            : "Where a university runs its Lens Academic workspace."
        }
        actions={
          inst ? (
            <Pill tone={inst.status === "active" ? "good" : inst.status === "pending_owner" ? "warn" : "bad"}>{STATUS_LABELS[inst.status]}</Pill>
          ) : undefined
        }
      />
      {inst && inst.status === "suspended" && (
        <p role="alert" className="mb-5 rounded-lg border border-warning/40 bg-[rgba(217,119,6,0.08)] px-4 py-3 text-[13px] text-text-main">
          MYHitch has suspended this institution{inst.statusNote ? `: ${inst.statusNote}` : "."} New members can&apos;t join and
          articles can&apos;t be submitted through it. Members still read the Lens Academic feed. Open a support ticket to resolve it.
        </p>
      )}
      {consoleRole && <ConsoleTabs tabs={CONSOLE_TABS.filter((t) => roleCan(membership.role, t.ability)).map(({ href, label }) => ({ href, label }))} />}
      {children}
    </>
  );
}
