"use client";

import { useState, useTransition } from "react";

import { dashCard, dashHeading } from "@/components/ui/DashboardKit";

import { setNotificationEmails } from "./actions";

/** Profile › Email notifications: one switch for the update emails (the bell keeps every update either way). */
export function EmailPreferences({ email, initialOn }: { email: string; initialOn: boolean }) {
  const [on, setOn] = useState(initialOn);
  const [msg, setMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle() {
    const next = !on;
    setOn(next);
    setMsg(null);
    startTransition(async () => {
      try {
        const r = await setNotificationEmails(next);
        if ("error" in r) {
          setOn(!next);
          setMsg(r.error);
        } else setMsg(next ? "Update emails are on." : "Update emails are off. Your updates stay under the bell.");
      } catch {
        setOn(!next);
        setMsg("Couldn't save that just now. Try again.");
      }
    });
  }

  return (
    <div className={dashCard + " mt-6"}>
      <h3 className={dashHeading}>Email notifications</h3>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[13px] font-medium text-text-main">Email me my Lens updates</p>
          <p className="mt-1 text-[12.5px] text-text-muted">
            Published articles, reviews, offers, appeals and Lens Academic news, sent to {email}. Several updates close
            together come as one email. Invitations to an institution are always emailed.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Email me my Lens updates"
          disabled={isPending}
          onClick={toggle}
          className={
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 " +
            (on ? "bg-primary" : "bg-line")
          }
        >
          <span
            className={
              "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform " + (on ? "translate-x-[22px]" : "translate-x-[2px]")
            }
          />
        </button>
      </div>
      {msg && (
        <p className="mt-3 text-[12.5px] text-text-muted" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
