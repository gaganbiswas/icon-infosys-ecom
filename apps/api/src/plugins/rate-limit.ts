/**
 * Redis-backed rate limits (§7): a global per-IP limit, and stricter per-route limits on auth.
 * The global limit fails open if Redis is down (storefront reads keep working, §15.4); routes that
 * set `skipOnError: false` (auth) fail closed instead.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { AppError } from "../lib/errors.ts";
import { MEDIA_PREFIX } from "./media.ts";
import type { Cache } from "./clients.ts";

export const GLOBAL_RATE_LIMIT = { max: 300, timeWindow: 60_000 } as const;

export const INTERNAL_TOKEN_HEADER = "x-internal-token";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** True when the request carries the storefront server's shared secret (compared in constant time). */
export function internalCaller(shared: string | undefined): (request: FastifyRequest) => boolean {
  if (shared === undefined) return () => false;
  const expected = digest(shared);
  return (request) => {
    const given = request.headers[INTERNAL_TOKEN_HEADER];
    return typeof given === "string" && timingSafeEqual(digest(given), expected);
  };
}

export async function registerRateLimit(
  app: FastifyInstance,
  redis: Cache,
  internalSecret?: string,
): Promise<void> {
  const isInternal = internalCaller(internalSecret);
  await app.register(rateLimit, {
    global: true,
    ...GLOBAL_RATE_LIMIT,
    redis,
    nameSpace: "rl:",
    skipOnError: true,
    // Media is static and immutable, and arrives in bursts (every image on a page, often from the
    // storefront's image optimiser on one IP). Nginx limits it in production.
    // The storefront's server renders pages for every customer from one IP; it proves itself with
    // a shared secret. Its routes (and Nginx) still limit each customer.
    allowList: (request) => request.url.startsWith(MEDIA_PREFIX) || isInternal(request),
    // After body parsing, before validation: malformed requests count too.
    hook: "preValidation",
    errorResponseBuilder: (_request, context) =>
      new AppError(429, "RATE_LIMITED", "Too many requests. Please try again later.", undefined, {
        "retry-after": String(Math.ceil(context.ttl / 1000)),
      }),
  });
}
