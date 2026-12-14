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
      { href: "/explore", label: "How to read" },
      { href: "/explore", label: "Search Articles" },
      { href: "/pricing", label: "Subscription Plans" },
      { href: "/categories", label: "Content Categories" },
      { href: "/explore", label: "Premium Access" },
      { href: "/reader-dashboard", label: "Bookmark Collections" },
      { href: "/reader-dashboard", label: "Vetted Creator Feeds" },
      { href: "/reader-dashboard", label: "Reader Dashboard" },
      { href: "/explore", label: "Community Discussions" },
      { href: "/explore", label: "Search Publications" },
    ],
  },
  {
    heading: "For Authors",
    links: [
      { href: "/about", label: "Vetting Requirements" },
      { href: "/author-dashboard", label: "Contributor Score Ranks" },
      { href: "/submit", label: "Submit an Article" },
      { href: "/submit", label: "Ingestion Word/PDF tool" },
      { href: "/submit", label: "AI Assistant Suite" },
      { href: "/author-dashboard", label: "Author Dashboard Portfolio" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { href: "/contact", label: "Help & Support" },
      { href: "/about", label: "Success Stories" },
      { href: "/integrations", label: "Developer APIs" },
      { href: "/functions", label: "System Specifications" },
      { href: "/governance", label: "Governance bylaws" },
      { href: "/about", label: "Research Guidelines" },
      { href: "/governance", label: "Double-Blind Review Policy" },
      { href: "/governance", label: "Appeal Intakes Form" },
      { href: "/functions", label: "Release Notes" },
    ],
  },
  {
    heading: "Company",
    links: [
      { href: "/about", label: "About Us" },
      { href: "/about", label: "Platform Mission" },
      { href: "/about", label: "Editorial Integrity Council" },
      { href: "/about", label: "Vetting Board members" },
      { href: "/about", label: "Careers" },
      { href: "/about", label: "Press Releases" },
      { href: "/contact", label: "Contact Us" },
      { href: "/about", label: "Partnerships" },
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
