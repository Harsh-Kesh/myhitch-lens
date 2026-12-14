"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { photoSrcSet } from "@/lib/photos";

export interface Slide {
  chip: string;
  title: string;
  dek: string;
  image: string;
  primary: { href: string; label: string };
  secondary?: { href: string; label: string };
}

const INTERVAL = 7000;

/**
 * Full-bleed hero carousel. Advances every seven seconds; pauses while hovered
 * or focused, and never auto-advances with reduced motion. Arrows, dots, swipe
 * and the arrow keys move it by hand.
 */
export function HeroSlider({ slides }: { slides: Slide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [cycle, setCycle] = useState(0);
  const swipe = useRef<number | null>(null);

  const show = useCallback(
    (next: number) => {
      setIndex((next + slides.length) % slides.length);
      setCycle((c) => c + 1);
    },
    [slides.length],
  );

  useEffect(() => {
    if (paused || slides.length < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setTimeout(() => show(index + 1), INTERVAL);
    return () => clearTimeout(id);
  }, [index, paused, cycle, show, slides.length]);

  return (
    <section
      className={cn("lx-slider", paused && "is-paused")}
      aria-roledescription="carousel"
      aria-label="Featured"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setPaused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") show(index + 1);
        if (event.key === "ArrowLeft") show(index - 1);
      }}
      onPointerDown={(event) => {
        swipe.current = event.clientX;
      }}
      onPointerUp={(event) => {
        if (swipe.current === null) return;
        const dx = event.clientX - swipe.current;
        swipe.current = null;
        if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
      }}
    >
      {slides.map((slide, i) => (
        <article
          key={slide.title}
          className={cn("lx-slide", i === index && "is-on")}
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${slides.length}`}
          aria-hidden={i !== index}
          inert={i !== index}
        >
          <div className="lx-slide-media" data-parallax="0.08">
            {/* eslint-disable-next-line @next/next/no-img-element -- remote editorial photo */}
            <img
              src={slide.image}
              srcSet={photoSrcSet(slide.image)}
              sizes="(min-width: 1600px) 1500px, 100vw"
              alt=""
              decoding="async"
              fetchPriority={i === 0 ? "high" : "auto"}
              onError={(event) => event.currentTarget.remove()}
            />
          </div>
          <div className="lx-slide-body">
            <span className="lx-chip">{slide.chip}</span>
            {i === 0 ? (
              <h1 className="lx-slide-title">{slide.title}</h1>
            ) : (
              <h2 className="lx-slide-title">{slide.title}</h2>
            )}
            <p className="lx-slide-dek">{slide.dek}</p>
            <div className="lx-slide-actions">
              <Link href={slide.primary.href} className="lx-btn lx-btn-sky">
                {slide.primary.label}
              </Link>
              {slide.secondary && (
                <Link
                  href={slide.secondary.href}
                  className="lx-btn lx-btn-ghost"
                >
                  {slide.secondary.label}
                </Link>
              )}
            </div>
          </div>
        </article>
      ))}

      {slides.length > 1 && (
        <>
          <button
            type="button"
            className="lx-arrow l"
            aria-label="Previous slide"
            onClick={() => show(index - 1)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            className="lx-arrow r"
            aria-label="Next slide"
            onClick={() => show(index + 1)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>

          <div className="lx-dots">
            {slides.map((slide, i) => (
              <button
                key={`${slide.title}-${i === index ? cycle : "idle"}`}
                type="button"
                aria-label={`Show slide ${i + 1}: ${slide.title}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => show(i)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
