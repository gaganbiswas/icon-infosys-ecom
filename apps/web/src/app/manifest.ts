import { BRAND } from "@icon/shared/brand";
import brand from "@icon/ui/tokens/brand.json";
import type { MetadataRoute } from "next";

// Web app manifest (§17, §18): add to home screen; no offline checkout.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name,
    short_name: BRAND.shortName,
    start_url: "/",
    lang: "en-IN",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: brand.themeColor,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
