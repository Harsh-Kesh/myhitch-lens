import Link from "next/link";
import type { ReactNode } from "react";

import { photoSrcSet } from "@/lib/photos";

/** Path under /public → hero photo; the navy wash keeps the white type readable over any of them. */

interface LandingHeroProps {
  /** Path under /public (e.g. `/images/home_hero.png`) or a full image URL. */
  image: string;
  /** Kept for the existing callers; the photo is always centred under the wash now. */
  imagePosition?: "left" | "right";
  badge: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  /** Replaces the default "Start publishing free" / "Talk to our team" buttons. */
  actions?: ReactNode;
}

/**
 * The headline band that opens every public page (brand portal design): a navy
 * band over a slowly parallaxing photo, with a sky label, a Playfair headline,
 * a lede and the page's actions. The `hero-*` class names are the hooks the
 * pages' GSAP entrance (HERO_REVEAL) animates.
 */
export function LandingHero({ image, badge, title, subtitle, actions }: LandingHeroProps) {
  return (
    <section className="hero-section lx-pagehero">
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative backdrop, may be a remote URL */}
      <img src={image} srcSet={photoSrcSet(image)} sizes="100vw" alt="" data-parallax="0.1" fetchPriority="high" decoding="async" />
      <div className="lx-wrap">
        <span className="hero-badge lx-label">{badge}</span>
        <h1 className="hero-title">{title}</h1>
        <p className="hero-subtitle">{subtitle}</p>
        <div className="hero-actions lx-actions">
          {actions ?? (
            <>
              <Link href="/auth/login?mode=signup" className="lx-btn lx-btn-sky">
                Start publishing free
              </Link>
              <Link href="/contact" className="lx-btn lx-btn-ghost">
                Talk to our team
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** The GSAP step every landing hero shares. */
export const HERO_REVEAL = {
  targets:
    ".hero-section .hero-badge, .hero-section .hero-title, .hero-section .hero-subtitle, .hero-section .hero-actions",
  y: 30,
  duration: 0.8,
  stagger: 0.15,
};
