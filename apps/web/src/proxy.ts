/**
 * Security headers for every page (§7): a strict Content-Security-Policy with a fresh nonce per
 * request (Next.js applies it to its own scripts and styles), plus the usual hardening headers.
 * Inline style *attributes* are allowed (style-src-attr): React and the UI primitives set them,
 * they cannot carry a nonce, and they cannot run script.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { storefrontEnv } from "./lib/env";

export function contentSecurityPolicy(
  nonce: string,
  options: {
    development: boolean;
    production: boolean;
    apiOrigin: string;
    mediaOrigins: readonly string[];
  },
): string {
  const { development, production, apiOrigin, mediaOrigins } = options;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    // Development tooling injects styles without the nonce.
    `style-src 'self' ${development ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' data: blob: ${mediaOrigins.join(" ")}`,
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(production ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function proxy(request: NextRequest): NextResponse {
  const env = storefrontEnv();
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const csp = contentSecurityPolicy(nonce, {
    development: process.env.NODE_ENV === "development",
    production: env.isProduction,
    apiOrigin: new URL(env.apiUrl).origin,
    mediaOrigins: env.mediaOrigins,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("cross-origin-opener-policy", "same-origin");
  response.headers.set(
    "permissions-policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  );
  if (env.isProduction) {
    response.headers.set(
      "strict-transport-security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: static files and image optimisation need no CSP.
      source:
        "/((?!_next/static|_next/image|favicon.ico|icons/|brand/|apple-touch-icon.png|og-default.png).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
