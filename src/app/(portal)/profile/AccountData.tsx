"use client";

import { useState, useTransition } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formControl } from "@/components/ui/Form";

import { deleteMyAccount } from "./actions";

const PHRASE = "DELETE";

/** Profile > Your data: download everything Lens holds about you, or delete your Lens account. */
export function AccountData() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();

  function runDelete() {
    setError(null);
    setBlockers([]);
    startTransition(async () => {
      try {
        const res = await deleteMyAccount(typed);
        // Success signs out and leaves the page; anything that comes back is a reason it didn't happen.
        if (res?.error) {
          setError(res.error);
          setBlockers(res.blockers ?? []);
        }
      } catch (e) {
        // The sign-out redirect surfaces as a thrown navigation in some setups; anything else is a real failure.
        if (e instanceof Error && /NEXT_REDIRECT/.test(e.message)) return;
        setError("Couldn't delete the account just now. Try again.");
      }
    });
  }

  return (
    <div className={dashCard + " mt-6"}>
      <h3 className={dashHeading}>Your data</h3>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[520px]">
          <p className="text-[13px] font-medium text-text-main">Download your data</p>
          <p className="mt-1 text-[12.5px] text-text-muted">
            A JSON file with your account, profile, articles, comments, follows, notifications, earnings and Research
            Studio papers.
          </p>
        </div>
        <a href="/api/account/export" className={buttonClasses("secondary", "sm")} download>
          Download
        </a>
      </div>

      <div className="mt-5 border-t border-line pt-5">
        <p className="text-[13px] font-medium text-text-main">Delete your Lens account</p>
        <p className="mt-1 text-[12.5px] text-text-muted">
          Your profile, comments, likes, follows and notifications are deleted and your articles are taken offline.
          Earnings records stay, without your name, because the law requires them. This only closes Lens: your MYHitch
          account stays, and signing in to Lens again starts a new, empty account. It can&apos;t be undone.
        </p>
        {!open ? (
          <Button size="sm" variant="secondary" className="mt-3 hover:border-danger hover:bg-danger" onClick={() => setOpen(true)}>
            Delete my account…
          </Button>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            <label className="text-[12.5px] text-text-muted" htmlFor="delete-confirm">
              Type <strong className="text-text-main">{PHRASE}</strong> to confirm.
            </label>
            <input id="delete-confirm" className={formControl + " max-w-[220px]"} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            <div className="flex gap-2">
              <Button size="sm" className="bg-danger hover:bg-danger" disabled={isPending || typed.trim() !== PHRASE} onClick={runDelete}>
                {isPending ? "Deleting…" : "Delete my account"}
              </Button>
              <Button size="sm" variant="secondary" disabled={isPending} onClick={() => { setOpen(false); setTyped(""); setError(null); setBlockers([]); }}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-[12.5px] text-danger" role="alert">
            <p>{error}</p>
            {blockers.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
