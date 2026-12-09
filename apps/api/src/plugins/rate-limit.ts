/**
 * Redis-backed rate limits (§7): a global per-IP limit, and stricter per-route limits on auth.
 * The global limit fails open if Redis is down (storefront reads keep working, §15.4); routes that
 * set `skipOnError: false` (auth) fail closed instead.
 */
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import { AppError } from "../lib/errors.ts";
import type { Cache } from "./clients.ts";

export const GLOBAL_RATE_LIMIT = { max: 300, timeWindow: 60_000 } as const;

export async function registerRateLimit(app: FastifyInstance, redis: Cache): Promise<void> {
  await app.register(rateLimit, {
    global: true,
    ...GLOBAL_RATE_LIMIT,
    redis,
    nameSpace: "rl:",
    skipOnError: true,
    // After body parsing, before validation: malformed requests count too.
    hook: "preValidation",
    errorResponseBuilder: (_request, context) =>
      new AppError(429, "RATE_LIMITED", "Too many requests. Please try again later.", undefined, {
        "retry-after": String(Math.ceil(context.ttl / 1000)),
      }),
  });
}
