import Image from "next/image";
import Link from "next/link";

/** The public footer (brand portal design): logo, four link columns, and the legal line. */

const FOOTER_COLUMNS: { heading: string; links: { href: string; label: string }[] }[] = [
  {
    heading: "For Readers",
    links: [
      { href: "/explore", label: "Search Articles" },
      { href: "/pricing", label: "Subscription Plans" },
      { href: "/business", label: "Lens Business" },
      { href: "/categories", label: "Content Categories" },
      { href: "/reader-dashboard", label: "Reader Dashboard" },
    ],
  },
  {
    heading: "For Authors",
    links: [
      { href: "/submit", label: "Submit an Article" },
      { href: "/author-dashboard", label: "Author dashboard" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { href: "/contact", label: "Help & Support" },
      { href: "/functions", label: "How it works" },
      { href: "/governance", label: "Publishing policies" },
    ],
  },
  {
    heading: "Company",
    links: [
      { href: "/about", label: "About Us" },
      { href: "/contact", label: "Contact Us" },
      { href: "/contact?subject=Partnership", label: "Partnerships" },
      { href: "/workflow", label: "Trust, Safety & Security" },
    ],
  },
];

/**
 * Lens's own legal pages: each shows the version MYHitch NexBoard sent, and until then links to MYHitch's main site
 * (NEXT_PUBLIC_TERMS_URL, NEXT_PUBLIC_PRIVACY_URL). See components/legal/LegalDocPage.tsx.
 */
const LEGAL_LINKS = [
  { label: "Terms of Service", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Legal", href: "/legal" },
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
            Trusted Knowledge. Verified Voices. Publishing, editorial review and analytics for verified authors – with AI
            that assists and editors who approve.
          </p>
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
          <span>&copy; {new Date().getFullYear()} MYHitch</span>
          <nav aria-label="Legal">
            {LEGAL_LINKS.map((l) => (
              <Link key={l.label} href={l.href}>
                {l.label}
              </Link>
            ))}
            <Link href="/contact">Contact</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
