"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";

import { markIndustryInterestRead, saveOrcid } from "./actions";

export function OrcidForm({ current, verified, orcidSignIn }: { current: string | null; verified: boolean; orcidSignIn: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(current ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        start(async () => {
          const r = await saveOrcid(value);
          if ("error" in r) setMsg({ ok: false, text: r.error });
          else {
            setMsg({ ok: true, text: value ? "Saved. It shows on your academic articles." : "Removed." });
            router.refresh();
          }
        });
      }}
    >
      <label className="min-w-[240px] flex-1">
        <span className={formLabel}>ORCID iD{verified ? " (confirmed by ORCID)" : ""}</span>
        <input className={formControl} value={value} onChange={(e) => setValue(e.target.value)} placeholder="0000-0002-1825-0097" />
      </label>
      <Button type="submit" disabled={pending}>
        Save
      </Button>
      {orcidSignIn && (
        <a href="/api/orcid/start" className="text-[13px] font-semibold text-primary hover:underline">
          Confirm with ORCID sign-in
        </a>
      )}
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`w-full text-[13px] ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}

/** Marks industry contact requests as read once the author has seen the list. */
export function MarkInterestRead({ unread }: { unread: number }) {
  useEffect(() => {
    if (unread > 0) void markIndustryInterestRead();
  }, [unread]);
  return null;
}
