/**
 * Photography for the public page heroes (brand portal design).
 *
 * Every photo below was checked on its Unsplash page (14 Dec 2026) and is
 * "Free to use under the Unsplash License" (https://unsplash.com/license):
 * free for commercial use, no permission or attribution needed. Not
 * Unsplash+ (paid) images. Chosen to show objects only - no people, logos,
 * product branding, screen content or identifiable institutions - because
 * the licence does not cover likeness or trademark rights.
 *
 * The licence does not allow selling the photos as they are, or using them
 * to build a competing photo service. Credits are kept here as good practice.
 */
export function photo(id: string, width = 900, height?: number): string {
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}${height ? `&h=${height}` : ""}&q=70`;
}

/**
 * A `srcset` for an Unsplash photo URL built by `photo()`, so the browser picks
 * a width that fits the screen. Returns undefined for any other image.
 */
export function photoSrcSet(url: string): string | undefined {
  const id = url.match(/images\.unsplash\.com\/photo-([0-9a-f-]+)/)?.[1];
  if (!id) return undefined;
  return [640, 960, 1280, 1800, 2400].map((w) => `${photo(id, w)} ${w}w`).join(", ");
}

/** One photo per public page hero, with its Unsplash source and photographer. */
export const PHOTOS = {
  /** Home - fountain pen on lined paper, by Aaron Burden. https://unsplash.com/photos/y02jEX_B0O0 */
  writing: "1455390582262-044cdead277a",
  /** Features - open notebook, pen and pencils on a desk, by Clay Banks. https://unsplash.com/photos/n9AaeihA9HI */
  desk: "1761322572550-967ea8c0bfd9",
  /** Workflow - letterpress wood type, by Bruno Martins. https://unsplash.com/photos/OhJmwB4XWLE */
  workflow: "1436918898788-ebce04d38e46",
  /** Specs & Functions - abstract blue lines and dots, by Conny Schneider. https://unsplash.com/photos/pREq0ns_p_E */
  analytics: "1644325349124-d1756b79dd42",
  /** Lens Academic - bookshelf of old books, by Eilis Garvey. https://unsplash.com/photos/fhOQfT1eVEA */
  campus: "1603058817990-2b9a9abbce86",
  /** Pricing - pen and card on a leather notebook, by Hayley Maxwell. https://unsplash.com/photos/bdvycycdu-M */
  pricing: "1617177435596-1c9e30d6d608",
  /** About - open book pages, by Patrick Tomasso. https://unsplash.com/photos/Oaqk7qqNh_c */
  team: "1457369804613-52c61a468e7d",
  /** Contact - white envelopes, by Diana Light. https://unsplash.com/photos/iZCHv8ViRdw */
  contact: "1567794636765-5e4869f627e1",
} as const;
