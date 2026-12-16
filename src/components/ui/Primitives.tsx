import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/** `.container` - the shared landing column (`.lx-wrap`): same width as the header, page hero and footer. */
export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("lx-wrap", className)}>
      {children}
    </div>
  );
}

/** `.badge-pill` - the small outlined capsule above section titles. */
export function BadgePill({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "lx-label",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The uppercase, letter-spaced variant used inside page heroes. */
export function HeroBadge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "lx-label",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** `.section-title` */
export function SectionTitle({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        "mb-4 font-display text-[40px] leading-[1.12] font-bold tracking-[-0.5px] text-text-main max-[768px]:text-[31px] max-[480px]:text-[27px]",
        className,
      )}
    >
      {children}
    </h2>
  );
}

/** `.section-subtitle` */
export function SectionSubtitle({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <p className={cn("text-base text-text-muted", className)}>{children}</p>;
}

/**
 * `.page-hero-section` - the reusable radial-gradient hero shared by every
 * secondary landing page.
 */
export function PageHero({
  badge,
  title,
  subtitle,
  backgroundImage,
  className,
}: {
  badge: ReactNode;
  title: ReactNode;
  subtitle: ReactNode;
  backgroundImage?: string;
  className?: string;
}) {
  return (
    <section className={cn("lx-pagehero", className)}>
      {backgroundImage && (
        // eslint-disable-next-line @next/next/no-img-element -- decorative backdrop
        <img src={backgroundImage} alt="" data-parallax="0.1" />
      )}
      <div className="lx-wrap">
        <span className="lx-label">{badge}</span>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
    </section>
  );
}

/** `.hero-accent` - the primary-coloured span inside hero headlines. */
export function HeroAccent({ children }: { children: ReactNode }) {
  return <span className="text-[var(--accent-ink,var(--sky-ink))]">{children}</span>;
}
