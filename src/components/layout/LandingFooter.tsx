import Image from "next/image";
import Link from "next/link";

/** The public footer (brand portal design): logo, four link columns, and the legal line. */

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
      { href: "/integrations", label: "Integrations" },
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

/**
 * Legal pages live on MYHitch's main site. Each link shows only once its address is set (NEXT_PUBLIC_TERMS_URL,
 * NEXT_PUBLIC_PRIVACY_URL), so the footer never offers a page that doesn't exist.
 */
const LEGAL_LINKS = [
  { label: "Terms of Service", href: process.env.NEXT_PUBLIC_TERMS_URL },
  { label: "Privacy Policy", href: process.env.NEXT_PUBLIC_PRIVACY_URL },
].filter((l): l is { label: string; href: string } => !!l.href && /^(https:\/\/|\/)/.test(l.href));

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
              <a key={l.label} href={l.href}>
                {l.label}
              </a>
            ))}
            <Link href="/contact">Contact</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
