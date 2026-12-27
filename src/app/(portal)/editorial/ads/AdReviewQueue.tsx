"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState } from "@/components/ui/DashboardKit";
import { formControl } from "@/components/ui/Form";
import { LocalTime } from "@/components/ui/LocalTime";
import type { StaffAdBookingView } from "@/lib/adBookings";
import { formatAud } from "@/lib/plans";

import { approveAd, decideAd } from "./actions";

const STATUS_LABEL: Record<string, string> = {
  changes_requested: "Changes requested",
  rejected: "Rejected",
  approved: "Approved, awaiting payment",
  hold_expired: "Hold ran out unpaid",
  booked: "Booked (paid)",
  unallocated: "Paid, no space: contact the advertiser",
};

function Details({ b }: { b: StaffAdBookingView }) {
  return (
    <div className="min-w-0 text-[12.5px] text-text-main">
      <p className="text-[13px] font-semibold">
        {b.formatLabel} · {b.issueLabel} · {formatAud(b.priceCents)}
      </p>
      <p className="text-text-muted">
        {b.brand} · by {b.advertiser} · sent <LocalTime iso={b.submittedAt} />
      </p>
      {b.headline && <p className="mt-1">“{b.headline}”</p>}
      <p className="mt-1 break-all">
        Link:{" "}
        <a href={b.destinationUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">
          {b.destinationUrl}
        </a>
      </p>
      {b.creativeUrl ? (
        <a href={b.creativeUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={b.creativeUrl} alt={`Artwork for ${b.brand}`} className="max-h-40 rounded border border-line" />
        </a>
      ) : (
        <p className="mt-1 text-text-muted">No artwork uploaded yet.</p>
      )}
      {b.notes && <p className="mt-1 whitespace-pre-wrap text-text-muted">Notes: {b.notes}</p>}
    </div>
  );
}

function WaitingRow({ b, gate }: { b: StaffAdBookingView; gate: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run(fn: () => Promise<{ ok: true } | { error: string }>) {
    setError(null);
    startTransition(async () => {
      const r = await fn();
      if ("error" in r) setError(r.error);
      else router.refresh();
    });
  }

  if (gate) {
    return (
      <li className="py-4">
        <Details b={b} />
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 py-4">
      <Details b={b} />
      <textarea
        className={formControl}
        rows={2}
        placeholder="Note to the advertiser (needed to ask for changes or reject)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error && <p className="text-[12px] text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={() => run(() => approveAd(b.id))}>
          Approve and hold space
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => decideAd(b.id, "changes_requested", note))}>
          Ask for changes
        </Button>
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => decideAd(b.id, "rejected", note))}>
          Reject
        </Button>
      </div>
    </li>
  );
}

/** `gate`: MYHitch decides these in NexBoard, so they are only shown here. */
export function AdReviewQueue({ waiting, recent, gate = false }: { waiting: StaffAdBookingView[]; recent: StaffAdBookingView[]; gate?: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <section className={dashCard}>
        <h3 className={dashHeading}>Waiting for review ({waiting.length})</h3>
        {gate && <p className="mb-2 text-[12.5px] text-text-muted">MYHitch decides these in NexBoard, under Approvals &gt; Lens &gt; Advertisements.</p>}
        {waiting.length === 0 ? (
          <EmptyState text="No ad bookings are waiting." />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {waiting.map((b) => (
              <WaitingRow key={b.id} b={b} gate={gate} />
            ))}
          </ul>
        )}
      </section>
      <section className={dashCard}>
        <h3 className={dashHeading}>Decided</h3>
        {recent.length === 0 ? (
          <EmptyState text="Nothing decided yet." />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {recent.map((b) => (
              <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <Details b={b} />
                <span className="rounded-full bg-line px-2 py-0.5 text-[11px] font-semibold text-text-main">{STATUS_LABEL[b.status] ?? b.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
