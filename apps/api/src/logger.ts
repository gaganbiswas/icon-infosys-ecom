/**
 * Logging (CLAUDE.md §2, §7): JSON via pino, a request ID on every line, and PII/secrets redacted.
 */
import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { LoggerOptions } from "pino";
import type { Config } from "./config.ts";

export const REDACTED = "[REDACTED]";

// Field names that may hold personal data or credentials, wherever they appear (two levels deep).
const SENSITIVE_KEYS = [
  "password",
  "currentPassword",
  "newPassword",
  "passwordHash",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "clientSecret",
  "apiKey",
  "licenseKey",
  "totp",
  "otp",
  "email",
  "phone",
  "fullName",
  "address",
  "addressLine1",
  "addressLine2",
  "postcode",
  "cookie",
  "authorization",
];

export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-csrf-token"]',
  'req.headers["x-internal-token"]',
  'req.headers["idempotency-key"]',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
];

/** Query strings can carry tokens (e.g. email verification links); log the path only. */
export function redactUrl(url: string): string {
  const index = url.indexOf("?");
  return index === -1 ? url : `${url.slice(0, index)}?${REDACTED}`;
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Reuse a well-formed upstream request ID (e.g. from Nginx) so logs correlate; otherwise mint one. */
export function requestIdFrom(header: string | string[] | undefined): string {
  return typeof header === "string" && REQUEST_ID.test(header) ? header : randomUUID();
}

/** pino-pretty is a dev dependency: absent from production images, so never required there. */
function prettyAvailable(): boolean {
  try {
    import.meta.resolve("pino-pretty");
    return true;
  } catch {
    return false;
  }
}

export function loggerOptions(
  config: Pick<Config, "logLevel" | "env">,
  canPrettyPrint: () => boolean = prettyAvailable,
): LoggerOptions {
  return {
    level: config.logLevel,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    serializers: {
      // Deliberately minimal: no headers, no body, no query string.
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: redactUrl(request.url),
        remoteAddress: request.ip,
      }),
    },
    // Human-readable logs only in development, and only if installed; otherwise JSON.
    ...(config.env === "development" && canPrettyPrint()
      ? { transport: { target: "pino-pretty" } }
      : {}),
  };
}
