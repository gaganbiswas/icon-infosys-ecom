/**
 * CSRF protection (§7) on every state-changing browser request, in addition to SameSite cookies.
 * Signed double-submit: a secret in the __Host-csrf cookie, and a token sent back in the
 * X-CSRF-Token header. Tokens are HMAC-bound (CSRF_SECRET) to the current session cookie, so
 * signing in or out invalidates them: clients fetch a fresh token from GET /v1/auth/csrf after.
 *
 * A route opts out only with `config: { csrf: false }` (e.g. payment webhooks, which carry their own
 * signature). Unknown routes are left to the 404 handler.
 */
import csrfProtection from "@fastify/csrf-protection";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { BASE_COOKIE_OPTIONS, CSRF_COOKIE, SESSION_COOKIE } from "./cookies.ts";

declare module "fastify" {
  interface FastifyContextConfig {
    /** false: no CSRF check (only for requests that are not made by browsers). */
    csrf?: boolean;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * What tokens are bound to: the raw session cookie, or a fixed value for visitors without one
 * (the token library refuses an empty binding). A signed session cookie never equals it.
 */
function sessionBinding(request: FastifyRequest): string {
  const cookie = request.cookies[SESSION_COOKIE];
  return cookie !== undefined && cookie !== "" ? cookie : "anonymous";
}

export async function registerCsrf(app: FastifyInstance, hmacKey: string): Promise<void> {
  await app.register(csrfProtection, {
    sessionPlugin: "@fastify/cookie",
    cookieKey: CSRF_COOKIE,
    cookieOpts: BASE_COOKIE_OPTIONS,
    csrfOpts: { hmacKey, userInfo: true },
    getUserInfo: sessionBinding,
    // Header only: never from the body or query string.
    getToken: (request) => {
      const header = request.headers["x-csrf-token"];
      return typeof header === "string" ? header : undefined;
    },
  });

  app.addHook("onRequest", (request, reply, done) => {
    const protectedRoute =
      request.routeOptions.url !== undefined && request.routeOptions.config.csrf !== false;
    if (SAFE_METHODS.has(request.method) || !protectedRoute) {
      done();
      return;
    }
    app.csrfProtection(request, reply, done);
  });
}

/** A token for the caller's current session cookie (sets the secret cookie on first use). */
export function issueCsrfToken(request: FastifyRequest, reply: FastifyReply): string {
  return reply.generateCsrf({ userInfo: sessionBinding(request) });
}
