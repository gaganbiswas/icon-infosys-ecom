/**
 * Storefront server configuration, validated when first used; a bad value stops the server rather
 * than serving broken pages (§7). Never import this from a client component.
 */
import { z } from "zod";

const url = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ""));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  STOREFRONT_URL: url,
  API_URL: url,
  API_INTERNAL_URL: z.preprocess((v) => (v === "" ? undefined : v), url.optional()),
  MEDIA_BASE_URL: z.preprocess((v) => (v === "" ? undefined : v), url.optional()),
  DEFAULT_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default("INR"),
  INTERNAL_API_TOKEN: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().min(32, "must be at least 32 characters").optional(),
  ),
});

export interface StorefrontEnv {
  isProduction: boolean;
  storefrontUrl: string;
  /** The API as browsers reach it. */
  apiUrl: string;
  /** The API as this server reaches it. */
  apiInternalUrl: string;
  /** Origins images are loaded from (CSP img-src). */
  mediaOrigins: string[];
  /** Proves to the API that requests come from this server (exempt from its per-IP limit). */
  internalApiToken: string | undefined;
  /** ISO 4217, the same as the API's (prices arrive with their own currency too). */
  currency: string;
}

let cached: StorefrontEnv | undefined;

export function storefrontEnv(): StorefrontEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid storefront configuration: ${problems}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    for (const [name, value] of Object.entries({
      STOREFRONT_URL: env.STOREFRONT_URL,
      API_URL: env.API_URL,
    })) {
      if (!value.startsWith("https://")) throw new Error(`${name} must use https in production.`);
    }
    // Every customer's pages are rendered from this one IP: without the token the API throttles.
    if (!env.INTERNAL_API_TOKEN) throw new Error("INTERNAL_API_TOKEN is required in production.");
  }
  const origins = new Set([new URL(env.API_URL).origin]);
  if (env.MEDIA_BASE_URL) origins.add(new URL(env.MEDIA_BASE_URL).origin);
  cached = {
    isProduction: env.NODE_ENV === "production",
    storefrontUrl: env.STOREFRONT_URL,
    apiUrl: env.API_URL,
    apiInternalUrl: env.API_INTERNAL_URL ?? env.API_URL,
    mediaOrigins: [...origins],
    internalApiToken: env.INTERNAL_API_TOKEN,
    currency: env.DEFAULT_CURRENCY,
  };
  return cached;
}
