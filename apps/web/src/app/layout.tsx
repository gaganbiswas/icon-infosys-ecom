import { BRAND, pageTitle } from "@icon/shared/brand";
import brand from "@icon/ui/tokens/brand.json";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.STOREFRONT_URL ?? "http://localhost:3000"),
  title: { default: BRAND.name, template: pageTitle("%s") },
  applicationName: BRAND.name,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icons/icon-32.png", type: "image/png", sizes: "32x32" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    siteName: BRAND.name,
    type: "website",
    locale: "en_GB",
    images: [{ url: "/og-default.png", width: 1200, height: 630, alt: BRAND.logoAlt }],
  },
};

// Light theme only (§18.3): tells browsers not to restyle form controls for OS dark mode.
export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: brand.themeColor,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
