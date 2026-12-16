"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { formControl } from "@/components/ui/Form";
import { cn } from "@/lib/cn";

/** One match from /api/academic/institutions. */
export interface InstitutionMatch {
  id: string;
  name: string;
  acronym: string | null;
  detail: string;
  website: string | null;
  domain: string | null;
}

const DEBOUNCE_MS = 250;

/**
 * The institution name on the Lens Academic request: type and choose from Australian institutions in ROR (ror.org).
 * Only a name chosen from the list counts, so it matches the registry exactly: typing again clears the choice. Posts
 * `institutionName` and the hidden `rorId`; the server checks the id with ROR again.
 */
export function InstitutionPicker({
  type,
  defaultName,
  defaultRorId,
  invalid,
  describedBy,
  onPick,
}: {
  /** The institution type on the form: it decides which kinds of ROR organisation are searched. */
  type: string;
  defaultName: string;
  defaultRorId: string;
  invalid: boolean;
  describedBy?: string;
  onPick: (match: InstitutionMatch | null) => void;
}) {
  const [text, setText] = useState(defaultName);
  const [pickedId, setPickedId] = useState(defaultName && defaultRorId ? defaultRorId : "");
  const [items, setItems] = useState<InstitutionMatch[]>([]);
  const [status, setStatus] = useState<"idle" | "searching" | "done" | "error">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function search(q: string) {
    if (timer.current) clearTimeout(timer.current);
    const mine = ++latest.current;
    if (q.trim().length < 2) {
      setItems([]);
      setStatus("idle");
      setOpen(false);
      return;
    }
    setStatus("searching");
    setOpen(true);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/academic/institutions?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}`);
        const body = (await res.json()) as { items?: InstitutionMatch[] };
        if (mine !== latest.current) return; // a newer keystroke took over
        setItems(Array.isArray(body.items) ? body.items : []);
        setStatus(res.ok ? "done" : "error");
        setActive(-1);
      } catch {
        if (mine !== latest.current) return;
        setItems([]);
        setStatus("error");
      }
    }, DEBOUNCE_MS);
  }

  function edit(value: string) {
    setText(value);
    if (pickedId) {
      setPickedId("");
      onPick(null);
    }
    search(value);
  }

  function choose(match: InstitutionMatch) {
    latest.current++; // drop any answer still on its way
    if (timer.current) clearTimeout(timer.current);
    setText(match.name);
    setPickedId(match.id);
    setOpen(false);
    setActive(-1);
    onPick(match);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && items.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length > 0) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
    } else if (e.key === "Enter" && open) {
      // Enter picks the highlighted match (or the only one) instead of sending the form.
      e.preventDefault();
      const match = items[active] ?? (items.length === 1 ? items[0] : undefined);
      if (match) choose(match);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  const listId = "institution-options";
  const showList = open && !pickedId && status !== "idle";

  return (
    <div className="relative">
      <input
        id="institutionName"
        name="institutionName"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        className={cn(formControl, invalid && "border-red-500 focus:border-red-500 focus:ring-red-500/20", pickedId && "border-primary")}
        value={text}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => !pickedId && items.length > 0 && setOpen(true)}
        onBlur={() => setOpen(false)}
        placeholder="Start typing, e.g. Monash"
        maxLength={150}
        required
      />
      <input type="hidden" name="rorId" value={pickedId} />

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Australian institutions"
          className="absolute top-full right-0 left-0 z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-bg-secondary py-1 shadow-card"
        >
          {items.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: it runs before the input's blur closes the list
              onMouseDown={(e) => {
                e.preventDefault();
                choose(m);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer px-4 py-2.5", i === active && "bg-primary-glow")}
            >
              <span className="block text-[14px] font-medium text-text-main">
                {m.name}
                {m.acronym && m.acronym !== m.name && <span className="text-text-muted"> ({m.acronym})</span>}
              </span>
              {m.detail && <span className="block text-[12px] text-text-muted">{m.detail}</span>}
            </li>
          ))}
          {status === "searching" && items.length === 0 && <li className="px-4 py-2.5 text-[13px] text-text-muted">Searching…</li>}
          {status === "done" && items.length === 0 && (
            <li className="px-4 py-2.5 text-[13px] text-text-muted">
              No Australian institution matches. Check the spelling, or try its full name or acronym.
            </li>
          )}
          {status === "error" && (
            <li className="px-4 py-2.5 text-[13px] text-red-600">The institution list isn&apos;t answering just now. Try again in a minute.</li>
          )}
        </ul>
      )}
    </div>
  );
}
