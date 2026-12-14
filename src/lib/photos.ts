/**
 * Photography for the public page heroes (brand portal design).
 *
 * Placeholder images served from Unsplash's CDN under the Unsplash licence;
 * swap the ids for licensed MYHitch photography before launch.
 */
export function photo(id: string, width = 900, height?: number): string {
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}${height ? `&h=${height}` : ""}&q=70`;
}

/** One photo per public page hero. */
export const PHOTOS = {
  writing: "1455390582262-044cdead277a",
  desk: "1497032628192-86f99bcd76bc",
  workflow: "1531403009284-440f080d1e12",
  analytics: "1551288049-bebda4e38f71",
  campus: "1562774053-701939374585",
  pricing: "1454165804606-c3d57bc86b40",
  team: "1522071820081-009f0129c71c",
  contact: "1423666639041-f56000c27a9a",
} as const;
