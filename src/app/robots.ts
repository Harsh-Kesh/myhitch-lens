import type { MetadataRoute } from "next";

import { noIndex, siteUrl } from "@/lib/siteUrl";

export const dynamic = "force-dynamic";

/** robots.txt: the public pages are open to crawlers; signed-in areas and APIs are not. Dev and pre-prod: nothing. */
export default function robots(): MetadataRoute.Robots {
  if (noIndex()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/explore",
        "/article",
        "/categories",
        "/auth/",
        "/dev-login",
        "/research-print/",
        "/author-dashboard",
        "/reader-dashboard",
        "/editorial",
        "/trust-safety",
        "/moderation",
        "/governance",
        "/profile",
        "/billing",
        "/notifications",
        "/submit",
        "/company",
        "/institution",
        "/research",
        "/student",
        "/analytics",
      ],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
