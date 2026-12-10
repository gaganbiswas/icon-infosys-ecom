import { BRAND } from "@icon/shared/brand";
import { storefrontEnv } from "./env";

/** Absolute URL on the storefront, for canonical links and JSON-LD. */
export function absoluteUrl(path: string): string {
  return `${storefrontEnv().storefrontUrl}${path}`;
}

export function breadcrumbJsonLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: BRAND.name,
    url: absoluteUrl("/"),
    logo: absoluteUrl("/brand/logo.png"),
  };
}
