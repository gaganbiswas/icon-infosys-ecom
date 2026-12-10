import { BRAND, pageTitle } from "@icon/shared/brand";
import brand from "@icon/ui/tokens/brand.json";
import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { CookieBanner } from "../components/cookie-banner";
import { MiniCart } from "../components/mini-cart";
import { Providers } from "../components/providers";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { storefrontEnv } from "../lib/env";
import "./globals.css";

// Downloaded at build time and served from this site: no requests to Google from visitors.
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
  variable: "--font-archivo",
});

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(storefrontEnv().storefrontUrl),
    title: {
      default: `${BRAND.name}: laptops, components, software and accessories`,
      template: pageTitle("%s"),
    },
    description:
      "Laptops, PC components, software and accessories from Icon Infosys, delivered across India. Prices include GST.",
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
      locale: "en_IN",
      images: [{ url: "/og-default.png", width: 1200, height: 630, alt: BRAND.logoAlt }],
    },
  };
}

// Light theme only (§18.3): tells browsers not to restyle form controls for OS dark mode.
export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: brand.themeColor,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page renders per request so it can carry that request's CSP nonce (§7).
  await connection();
  const env = storefrontEnv();
  return (
    <html lang="en-IN" className={archivo.variable}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <Providers apiUrl={env.apiUrl}>
          <a
            href="#main"
            className="sr-only z-50 rounded-md bg-white px-4 py-3 font-semibold text-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          >
            Skip to content
          </a>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          <SiteFooter />
          <MiniCart />
          <CookieBanner />
        </Providers>
      </body>
    </html>
  );
}
