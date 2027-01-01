"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { PAGE_HEIGHT, PAGE_WIDTH } from "@/lib/businessPageDesign";
import { cn } from "@/lib/cn";

/**
 * Reads a magazine as a flipbook: two pages side by side on wide screens (the cover on its own, like a printed
 * magazine), one at a time on phones; arrows, keys and swipes. The shared Business magazine and companies' own
 * magazines both open in it; they only differ in what each page draws.
 */

const BTN = "flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm text-white/85 transition hover:bg-white/10 hover:text-white disabled:opacity-30";

export function Flipbook({
  title,
  count,
  startPage,
  address,
  back,
  drawPage,
  drawThumb,
  pageLabel,
}: {
  title: string;
  count: number;
  startPage: number;
  /** The issue's own address; the open page is added to it. */
  address: string;
  back: { href: string; label: string };
  /** Page 1 is the cover. */
  drawPage: (n: number) => ReactNode;
  drawThumb: (n: number) => ReactNode;
  pageLabel: (n: number) => string;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const [single, setSingle] = useState(false);
  const [page, setPage] = useState(Math.min(startPage, count));
  const [thumbs, setThumbs] = useState(false);
  const touch = useRef<number | null>(null);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      setSize({ w: e.contentRect.width, h: e.contentRect.height });
      setSingle(e.contentRect.width < 760);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const spread = useCallback(
    (n: number): [number | null, number | null] => {
      if (single) return [n, null];
      if (n <= 1) return [null, 1];
      const left = n % 2 === 0 ? n : n - 1;
      return [left, left + 1 <= count ? left + 1 : null];
    },
    [single, count],
  );
  const [left, right] = spread(page);
  const first = (n: number) => (single ? n : n <= 1 ? 1 : n % 2 === 0 ? n : n - 1);
  const next = single ? page + 1 : page <= 1 ? 2 : (left ?? 0) + 2;
  const prev = single ? page - 1 : page <= 1 ? 0 : left === 2 ? 1 : (left ?? 0) - 2;
  const go = useCallback((to: number) => setPage(first(Math.max(1, Math.min(count, to)))), [count, single]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" && next <= count) go(next);
      if (e.key === "ArrowLeft" && prev >= 1) go(prev);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, next, prev, count]);

  // Keep the address in step, so a page can be shared.
  useEffect(() => {
    window.history.replaceState(null, "", `${address}${page > 1 ? `?page=${page}` : ""}`);
  }, [page, address]);

  const shown = single ? 1 : 2;
  const scale = Math.min((size.w - 24) / (PAGE_WIDTH * shown), (size.h - 24) / PAGE_HEIGHT);
  const pageW = Math.max(120, PAGE_WIDTH * scale);

  const render = (n: number | null) => {
    if (n === null) return <div style={{ width: pageW }} />;
    return (
      <div style={{ width: pageW }} className="bg-white shadow-2xl">
        {drawPage(n)}
      </div>
    );
  };

  return (
    <div className="flex h-[calc(100dvh-80px)] min-h-[520px] flex-col bg-[#14161c] text-white">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={back.href} className={BTN}>
            ← {back.label}
          </Link>
          <p className="truncate text-sm font-semibold">{title}</p>
        </div>
        <div className="flex items-center gap-1">
          <span className="px-2 text-sm text-white/70">
            {left && right ? `${left}–${right}` : (left ?? right)} / {count}
          </span>
          <button type="button" className={cn(BTN, thumbs && "bg-white/10")} onClick={() => setThumbs((t) => !t)}>
            Pages
          </button>
        </div>
      </div>

      <div
        ref={stage}
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (dx < -50 && next <= count) go(next);
          if (dx > 50 && prev >= 1) go(prev);
        }}
      >
        <div className="flex items-center">
          {single ? render(page) : (
            <>
              {render(left)}
              {render(right)}
            </>
          )}
        </div>
        <button type="button" aria-label="Previous page" disabled={prev < 1} onClick={() => go(prev)} className={cn(BTN, "absolute top-1/2 left-2 -translate-y-1/2 bg-black/30 text-xl")}>
          ‹
        </button>
        <button type="button" aria-label="Next page" disabled={next > count} onClick={() => go(next)} className={cn(BTN, "absolute top-1/2 right-2 -translate-y-1/2 bg-black/30 text-xl")}>
          ›
        </button>
      </div>

      {thumbs && (
        <div className="flex gap-3 overflow-x-auto border-t border-white/10 px-4 py-3">
          {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => go(n)}
              className={cn("w-[72px] shrink-0 cursor-pointer [contain-intrinsic-size:72px_124px] [content-visibility:auto] text-left text-[11px] text-white/70", (n === left || n === right) && "text-white")}
            >
              <span className={cn("block overflow-hidden rounded-sm ring-2", n === left || n === right ? "ring-sky-400" : "ring-transparent")}>
                {drawThumb(n)}
              </span>
              <span className="mt-1 block truncate">{pageLabel(n)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
