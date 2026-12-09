/**
 * Breached-password check (§5.1) using Have I Been Pwned's k-anonymity range API: only the first 5
 * hex characters of the password's SHA-1 are sent, and responses are padded so their size reveals
 * nothing. If the service is slow or down the check fails open: registration must not depend on it.
 */
import { createHash } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";

export interface BreachedPasswordChecker {
  isBreached(password: string): Promise<boolean>;
}

export const HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 3_000;

export function hibpChecker(options: {
  logger: Pick<FastifyBaseLogger, "warn">;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}): BreachedPasswordChecker {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  return {
    async isBreached(password) {
      // SHA-1 is what the HIBP range API is keyed by; it is not used for storage or security here.
      const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
      const prefix = digest.slice(0, 5);
      const suffix = digest.slice(5);
      try {
        const response = await fetchImpl(`${HIBP_RANGE_URL}${prefix}`, {
          headers: { "Add-Padding": "true", "User-Agent": "icon-infosys-api" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          options.logger.warn({ status: response.status }, "breached-password check unavailable");
          return false;
        }
        const body = await response.text();
        for (const line of body.split("\n")) {
          const [candidate, count] = line.trim().split(":");
          // Padding entries have a count of 0.
          if (candidate === suffix) return Number(count) > 0;
        }
        return false;
      } catch (error) {
        options.logger.warn({ err: error }, "breached-password check failed; allowing password");
        return false;
      }
    },
  };
}

/** For local development without network access, and tests. Refused in production by config. */
export const noBreachCheck: BreachedPasswordChecker = {
  isBreached: () => Promise.resolve(false),
};
