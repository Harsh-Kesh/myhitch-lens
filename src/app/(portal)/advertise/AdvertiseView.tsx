"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState } from "@/components/ui/DashboardKit";
import { formControl, formLabel } from "@/components/ui/Form";
import { LocalTime } from "@/components/ui/LocalTime";
import type { AdBookingView } from "@/lib/adBookings";
import type { AdFormat, AdProduct } from "@/lib/adCatalog";
import { cn } from "@/lib/cn";
import { formatAud } from "@/lib/plans";

import { bookAd, changeAd, payForAd, withdrawAd } from "./actions";

const GROUP_LABEL: Record<AdProduct["group"], string> = {
  page: "Magazine pages",
  cover: "Covers",
  sponsored: "Sponsored articles",
  homepage: "Homepage",
};

const STATUS: Record<string, { label: string; className: string }> = {
  submitted: { label: "In review", className: "bg-warning/10 text-warning" },
  changes_requested: { label: "Changes requested", className: "bg-danger/10 text-danger" },
  rejected: { label: "Not approved", className: "bg-danger/10 text-danger" },
  approved: { label: "Approved: pay to book", className: "bg-primary/10 text-primary" },
  hold_expired: { label: "Hold ran out", className: "bg-danger/10 text-danger" },
  booked: { label: "Booked", className: "bg-success/10 text-success" },
  unallocated: { label: "Paid: MYHitch will contact you", className: "bg-warning/10 text-warning" },
};

interface Draft {
  format: AdFormat | "";
  issueMonth: string;
  brand: string;
  destinationUrl: string;
  creativeUrl: string;
  headline: string;
  notes: string;
}

export function AdvertiseView({
  products,
  issues,
  spaces,
  isBusiness,
  bookings,
}: {
  products: AdProduct[];
  issues: { id: string; label: string }[];
  spaces: Record<string, Record<AdFormat, number>>;
  isBusiness: boolean;
  bookings: AdBookingView[];
}) {
  const router = useRouter();
  const empty: Draft = { format: "", issueMonth: issues[0]?.id ?? "", brand: "", destinationUrl: "", creativeUrl: "", headline: "", notes: "" };
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  const groups = (Object.keys(GROUP_LABEL) as AdProduct["group"][]).map((g) => ({ g, items: products.filter((p) => p.group === g) }));
  const left = (f: AdFormat) => spaces[draft.issueMonth]?.[f] ?? 0;
  const chosen = products.find((p) => p.format === draft.format);

  function set<K extends keyof Draft>(k: K, v: Draft[K]) {
    setDraft((d) => ({ ...d, [k]: v }));
  }

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !json.url) setError(json.error ?? "Upload failed. Try again.");
      else set("creativeUrl", json.url);
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    setError(null);
    setDone(null);
    startTransition(async () => {
      const input = { ...draft, format: draft.format as string };
      const r = editing ? await changeAd(editing, input) : await bookAd(input);
      if ("error" in r) setError(r.error);
      else {
        setDone(editing ? "Sent back to MYHitch for review." : "Booking sent. MYHitch reviews it and lets you know.");
        setDraft(empty);
        setEditing(null);
        router.refresh();
      }
    });
  }

  function edit(b: AdBookingView) {
    setEditing(b.id);
    setDraft({
      format: b.format as AdFormat,
      issueMonth: issues.some((i) => i.id === b.issueMonth) ? b.issueMonth : (issues[0]?.id ?? ""),
      brand: b.brand,
      destinationUrl: b.destinationUrl,
      creativeUrl: b.creativeUrl ?? "",
      headline: b.headline ?? "",
      notes: b.notes ?? "",
    });
    document.getElementById("book-ad")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Rate card + booking form */}
      <section id="book-ad" className={dashCard}>
        <h3 className={dashHeading}>{editing ? "Change your booking" : "Book an ad"}</h3>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={formLabel} htmlFor="ad-issue">Issue</label>
            <select id="ad-issue" className={formControl} value={draft.issueMonth} onChange={(e) => set("issueMonth", e.target.value)}>
              {issues.map((i) => (
                <option key={i.id} value={i.id}>{i.label}</option>
              ))}
            </select>
          </div>
        </div>

        {groups.map(({ g, items }) => (
          <div key={g} className="mb-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-text-muted">{GROUP_LABEL[g]}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((p) => {
                const full = left(p.format) < 1;
                const locked = !!p.businessOnly && !isBusiness;
                const disabled = full || locked;
                return (
                  <label
                    key={p.format}
                    className={cn(
                      "flex items-start gap-2 rounded-lg border p-3",
                      disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                      draft.format === p.format ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                    )}
                  >
                    <input
                      type="radio"
                      name="ad-format"
                      className="mt-0.5 size-4 accent-primary"
                      checked={draft.format === p.format}
                      disabled={disabled}
                      onChange={() => set("format", p.format)}
                    />
                    <span className="flex-1 text-[12.5px] text-text-main">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold">{p.label}</span>
                        <span className="font-semibold text-primary">{formatAud(p.cents)}</span>
                      </span>
                      <span className="mt-0.5 block text-[11px] text-text-muted">{p.note}</span>
                      <span className={cn("mt-0.5 block text-[11px]", full ? "text-danger" : "text-text-muted")}>
                        {locked ? "Lens Business customers only" : full ? "Fully booked for this issue" : `${left(p.format)} left in this issue`}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={formLabel} htmlFor="ad-brand">Brand or business name</label>
            <input id="ad-brand" className={formControl} maxLength={120} value={draft.brand} onChange={(e) => set("brand", e.target.value)} />
          </div>
          <div>
            <label className={formLabel} htmlFor="ad-url">Link (https://)</label>
            <input id="ad-url" className={formControl} type="url" placeholder="https://" value={draft.destinationUrl} onChange={(e) => set("destinationUrl", e.target.value)} />
          </div>
          <div>
            <label className={formLabel} htmlFor="ad-headline">Headline (optional)</label>
            <input id="ad-headline" className={formControl} maxLength={140} value={draft.headline} onChange={(e) => set("headline", e.target.value)} />
          </div>
          <div>
            <label className={formLabel} htmlFor="ad-file">Artwork (image)</label>
            <input
              id="ad-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="block w-full text-[12px]"
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
            />
            <p className="mt-1 text-[11px] text-text-muted">
              {uploading ? "Uploading..." : draft.creativeUrl ? "Artwork added." : "You can also send it later: MYHitch will ask."}
            </p>
          </div>
          <div className="sm:col-span-2">
            <label className={formLabel} htmlFor="ad-notes">Notes for MYHitch (optional)</label>
            <textarea id="ad-notes" className={formControl} rows={3} maxLength={2000} value={draft.notes} onChange={(e) => set("notes", e.target.value)} />
          </div>
        </div>

        {error && <p className="mt-3 text-[12.5px] text-danger">{error}</p>}
        {done && <p className="mt-3 text-[12.5px] text-success">{done}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={pending || uploading || !draft.format || !draft.brand.trim() || !draft.destinationUrl.trim()} onClick={submit}>
            {pending ? "Sending..." : editing ? "Send changes" : chosen ? `Send for review (${formatAud(chosen.cents)} once approved)` : "Send for review"}
          </Button>
          {editing && (
            <Button variant="secondary" onClick={() => { setEditing(null); setDraft(empty); }}>
              Cancel
            </Button>
          )}
          <span className="text-[11px] text-text-muted">One-time price per placement. You pay only after MYHitch approves the ad.</span>
        </div>
      </section>

      {/* My bookings */}
      <section className={dashCard}>
        <h3 className={dashHeading}>Your bookings</h3>
        {bookings.length === 0 ? (
          <EmptyState text="You haven't booked an ad yet." />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {bookings.map((b) => (
              <BookingRow key={b.id} b={b} onEdit={() => edit(b)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function BookingRow({ b, onEdit }: { b: AdBookingView; onEdit: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const badge = STATUS[b.status] ?? { label: b.status, className: "bg-line text-text-muted" };

  function pay() {
    setError(null);
    startTransition(async () => {
      const r = await payForAd(b.id);
      if ("error" in r) setError(r.error);
      else if ("url" in r) window.location.assign(r.url);
      else router.refresh();
    });
  }
  function withdraw() {
    if (!confirm("Withdraw this booking?")) return;
    setError(null);
    startTransition(async () => {
      const r = await withdrawAd(b.id);
      if ("error" in r) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-text-main">
          {b.formatLabel} · {b.issueLabel}
        </p>
        <p className="text-[12px] text-text-muted">
          {b.brand} · {formatAud(b.priceCents)}
        </p>
        <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", badge.className)}>{badge.label}</span>
        {b.status === "approved" && b.holdUntil && (
          <p className="mt-1 text-[11px] text-text-muted">
            Space held until <LocalTime iso={b.holdUntil} />
          </p>
        )}
        {b.reviewNote && (b.status === "changes_requested" || b.status === "rejected") && (
          <p className="mt-1 max-w-xl text-[12px] text-text-main">MYHitch: {b.reviewNote}</p>
        )}
        {error && <p className="mt-1 text-[11px] text-danger">{error}</p>}
      </div>
      <div className="flex gap-2">
        {(b.status === "approved" || b.status === "hold_expired") && !b.paid && (
          <Button size="sm" disabled={pending} onClick={pay}>
            {pending ? "Opening payment..." : `Pay ${formatAud(b.priceCents)}`}
          </Button>
        )}
        {(b.status === "changes_requested" || b.status === "submitted") && (
          <Button size="sm" variant="secondary" onClick={onEdit}>
            Edit
          </Button>
        )}
        {["submitted", "changes_requested", "approved", "hold_expired"].includes(b.status) && !b.paid && (
          <Button size="sm" variant="secondary" disabled={pending} onClick={withdraw}>
            Withdraw
          </Button>
        )}
      </div>
    </li>
  );
}
