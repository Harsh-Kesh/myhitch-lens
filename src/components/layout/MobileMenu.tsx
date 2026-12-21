"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { isActiveNav, LANDING_NAV } from "@/components/layout/LandingHeader";
import { CloseIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

/** `createPortal` needs `document.body`, which only exists after hydration. */
const subscribeToNothing = () => () => {};

/**
 * Full-screen menu for phones and tablets. Portalled to <body>; locks page
 * scroll while open; closes on Escape, on navigation and when the window grows
 * past the tablet breakpoint; and hands focus back when it closes.
 */
export function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const closeRef = useRef<HTMLButtonElement>(null);
  const isMounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  // Navigating closes the menu (back/forward included).
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (open && openedOn.current !== pathname) onClose();
    openedOn.current = pathname;
  }, [pathname, open, onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const wide = window.matchMedia("(min-width: 901px)");
    const onWide = () => {
      if (wide.matches) onClose();
    };
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!isMounted) return null;

  return createPortal(
    <div
      id="lx-mobile-menu"
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
      aria-hidden={!open}
      inert={!open}
      className={cn("lx-mm", open && "is-open")}
    >
      <div className="lx-mm-top">
        <Image src="/images/logo.png" alt="MYHitch Lens" width={160} height={91} />
        <button
          ref={closeRef}
          type="button"
          className="lx-menu-btn"
          style={{ display: "inline-grid" }}
          aria-label="Close menu"
          onClick={onClose}
        >
          <CloseIcon className="size-6" />
        </button>
      </div>
      <nav aria-label="Main">
        {LANDING_NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={onClose}
            aria-current={isActiveNav(pathname, item.href) ? "page" : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="lx-mm-actions">
        <Link href="/auth/login?mode=signup" onClick={onClose} className="lx-btn lx-btn-ink">
          Start free
        </Link>
        <Link href="/auth/choose" onClick={onClose} className="lx-btn lx-btn-line">
          Sign in
        </Link>
      </div>
    </div>,
    document.body,
  );
}
