"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Scroll effects for the public pages:
 * - `[data-reveal]` elements fade up once they enter the viewport (`.is-in`),
 *   staggered by an optional `--i` custom property;
 * - `[data-parallax]` elements get a `--py` offset as they cross the viewport
 *   (the factor is the attribute's value, default 0.12).
 * Re-scans on every route change. With reduced motion, everything shows at once
 * and nothing moves.
 */
export function ScrollFx() {
  const pathname = usePathname();

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !("IntersectionObserver" in window)) return;

    // Content renders visible. Only what is still below the fold is tucked away
    // to fade in on scroll, so nothing on screen waits for JavaScript or flickers.
    const fold = window.innerHeight * 0.92;
    const reveals = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)")).filter(
      (el) => el.getBoundingClientRect().top > fold,
    );
    reveals.forEach((el) => el.classList.add("lx-pending"));

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove("lx-pending");
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );
    reveals.forEach((el) => io.observe(el));

    const layers = Array.from(document.querySelectorAll<HTMLElement>("[data-parallax]"));
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight;
      for (const el of layers) {
        const box = (el.parentElement ?? el).getBoundingClientRect();
        if (box.bottom < -200 || box.top > vh + 200) continue;
        const factor = Number(el.dataset.parallax) || 0.12;
        const limit = box.height * 0.07;
        const offset = Math.max(-limit, Math.min(limit, (box.top + box.height / 2 - vh / 2) * -factor));
        el.style.setProperty("--py", `${offset.toFixed(1)}px`);
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    if (layers.length) {
      update();
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll);
    }

    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return null;
}
