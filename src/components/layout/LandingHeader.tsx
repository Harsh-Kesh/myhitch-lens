"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { MobileMenu } from "@/components/layout/MobileMenu";
import { MenuIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

export const LANDING_NAV = [
  { href: "/", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/workflow", label: "Workflow" },
  { href: "/functions", label: "How it works" },
  { href: "/academic", label: "Lens Academic" },
  { href: "/business", label: "Lens Business" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
] as const;

export function isActiveNav(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

/** The topbar's date line, in Australian English (empty on the server, so hydration agrees). */
const subscribeToNothing = () => () => {};
const formatToday = () =>
  new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Australia/Sydney",
  }).format(new Date());

function useToday(): string {
  return useSyncExternalStore(subscribeToNothing, formatToday, () => "");
}

/**
 * The public header (brand portal design): a topbar with the date, the centred
 * logo and the sign-in actions, over a navigation bar. Once the page scrolls the
 * topbar slides away, a small logo and a "Start free" button slide into the
 * navigation bar, and a sky line along its bottom edge tracks reading progress.
 */
export function LandingHeader() {
  const pathname = usePathname();
  const today = useToday();
  const headerRef = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    let frame = 0;
    // Page height and breakpoint are measured on load/resize only, so a scroll
    // frame never forces a layout read.
    let threshold = 104;
    let max = 0;
    const measure = () => {
      threshold = window.matchMedia("(max-width: 900px)").matches ? 64 : 104;
      max = document.documentElement.scrollHeight - window.innerHeight;
    };
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setScrolled(y > threshold);
      headerRef.current?.style.setProperty("--p", max > 0 ? Math.min(1, y / max).toFixed(4) : "0");
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onResize = () => {
      measure();
      onScroll();
    };
    measure();
    update();
    // content below can change height (images, fonts): re-measure when it does
    const ro = new ResizeObserver(onResize);
    ro.observe(document.body);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <header ref={headerRef} className={cn("lx-header", scrolled && "is-scrolled")}>
        <div className="lx-wrap lx-topbar">
          <div className="lx-tb-left">
            <button
              type="button"
              className="lx-menu-btn"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-controls="lx-mobile-menu"
              onClick={() => setMenuOpen(true)}
            >
              <MenuIcon className="size-6" />
            </button>
            <span>
              <b>Trusted Knowledge. Verified Voices.</b>
              <span>{today}</span>
            </span>
          </div>

          <Link href="/" className="lx-tb-logo" aria-label="MYHitch Lens, home">
            <Image src="/images/logo.png" alt="MYHitch Lens" width={280} height={159} priority />
          </Link>

          <div className="lx-tb-right">
            <Link href="/auth/choose" className="lx-btn lx-btn-line lx-signin">
              Sign in
            </Link>
            <Link href="/auth/login?mode=signup" className="lx-btn lx-btn-ink">
              Start free
            </Link>
          </div>
        </div>

        <div className="lx-navbar">
          <div className="lx-wrap lx-nb">
            <Link href="/" className="lx-nb-logo" aria-hidden="true" tabIndex={-1}>
              <Image src="/images/logo.png" alt="" width={120} height={68} />
            </Link>
            <nav className="lx-nb-links" aria-label="Main">
              {LANDING_NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActiveNav(pathname, item.href) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="lx-nb-cta" aria-hidden={!scrolled}>
              <Link href="/auth/login?mode=signup" className="lx-btn lx-btn-sky" tabIndex={scrolled ? 0 : -1}>
                Start free
              </Link>
            </div>
          </div>
          <span className="lx-progress" aria-hidden="true" />
        </div>
      </header>

      <MobileMenu open={menuOpen} onClose={closeMenu} />
    </>
  );
}
