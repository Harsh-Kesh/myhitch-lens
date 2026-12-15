/** The public address of this Lens deployment, without a trailing slash (AUTH_URL; the live site when unset). */
export function siteUrl(): string {
  return (process.env.AUTH_URL?.trim() || "https://www.myhitchlens.com.au").replace(/\/+$/, "");
}

/** Dev and pre-production set LENS_NOINDEX=true: robots.txt then disallows everything and the sitemap is empty. */
export function noIndex(): boolean {
  return process.env.LENS_NOINDEX === "true";
}
