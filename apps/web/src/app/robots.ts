import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { absoluteUrl } from "../lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  // Built per request: the storefront URL is runtime configuration, not known at build time.
  await connection();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Personal pages and endless filtered/search variations.
      disallow: [
        "/cart",
        "/wishlist",
        "/sign-in",
        "/register",
        "/verify-email",
        "/forgot-password",
        "/reset-password",
        "/search",
        "/compare",
      ],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
