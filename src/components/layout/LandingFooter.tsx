"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import {
  CheckSquareIcon,
  FacebookIcon,
  InstagramIcon,
  LinkedInIcon,
  RedditIcon,
  XIcon,
  YouTubeIcon,
} from "@/components/ui/icons";

/** The public footer (brand portal design): logo and socials, four link columns, and the legal line. */

const FOOTER_COLUMNS: { heading: string; links: { href: string; label: string }[] }[] = [
  {
    heading: "For Readers",
    links: [
      { href: "/explore", label: "Search Articles" },
      { href: "/pricing", label: "Subscription Plans" },
      { href: "/categories", label: "Content Categories" },
      { href: "/reader-dashboard", label: "Reader Dashboard" },
    ],
  },
  {
    heading: "For Authors",
    links: [
      { href: "/submit", label: "Submit an Article" },
      { href: "/author-dashboard", label: "Author Dashboard Portfolio" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { href: "/contact", label: "Help & Support" },
      { href: "/integrations", label: "Developer APIs" },
      { href: "/functions", label: "System Specifications" },
      { href: "/governance", label: "Governance bylaws" },
    ],
  },
  {
    heading: "Company",
    links: [
      { href: "/about", label: "About Us" },
      { href: "/contact", label: "Contact Us" },
      { href: "/contact?subject=Partnership", label: "Partnerships" },
      { href: "/governance", label: "Trust, Safety & Security" },
    ],
  },
];

const SOCIALS: { label: string; icon: ReactNode }[] = [
  { label: "Facebook", icon: <FacebookIcon className="size-4" /> },
  { label: "LinkedIn", icon: <LinkedInIcon className="size-4" /> },
  { label: "X", icon: <XIcon className="size-4" /> },
  { label: "YouTube", icon: <YouTubeIcon className="size-4" /> },
  { label: "Instagram", icon: <InstagramIcon className="size-4" /> },
  { label: "Reddit", icon: <RedditIcon className="size-4" /> },
];

const LEGAL_LINKS = [
  "Terms of Service",
  "Privacy Policy",
  "CA Notice at Collection",
  "Your Privacy Choices",
  "Accessibility",
  "Sitemap",
];

export function LandingFooter() {
  return (
    <footer className="lx-footer">
      <div className="lx-wrap lx-ftr">
        <div>
          <Link href="/" className="lx-f-logo" aria-label="MYHitch Lens, home">
            <Image src="/images/logo.png" alt="MYHitch Lens" width={200} height={113} />
          </Link>
          <p>
            Trusted Knowledge, Verified Voices. An advanced article sharing, editorial review, and analytics platform
            powered by AI.
          </p>
          <div className="lx-social" aria-label="Follow us">
            {SOCIALS.map((social) => (
              <button
                key={social.label}
                type="button"
                aria-label={social.label}
                onClick={() => alert(`${social.label} - Simulated`)}
              >
                {social.icon}
              </button>
            ))}
          </div>
        </div>
        {FOOTER_COLUMNS.map((column) => (
          <div key={column.heading}>
            <h2>{column.heading}</h2>
            <ul>
              {column.links.map((link, index) => (
                <li key={`${link.href}-${index}`}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="lx-ftr-base">
        <div className="lx-wrap">
          <span>&copy; 2015 - 2026 MYHitch&reg; Global LLC</span>
          <nav aria-label="Legal">
            {LEGAL_LINKS.map((label) => (
              <button key={label} type="button" onClick={() => alert(`${label} - Simulated`)}>
                {label}
                {label === "Your Privacy Choices" && <CheckSquareIcon className="size-3.5" />}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
