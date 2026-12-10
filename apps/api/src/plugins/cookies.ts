/**
 * Cookies (§7): every cookie is __Host- prefixed (Secure, Path=/, no Domain, so it cannot be set
 * or read by sibling subdomains), HttpOnly and signed with SESSION_SECRET.
 */
import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SessionRecord } from "../modules/auth/sessions.ts";

export const SESSION_COOKIE = "__Host-sid";
export const CSRF_COOKIE = "__Host-csrf";
/** Links a visitor to their guest cart (§5.5); merged into the account cart after sign-in. */
export const GUEST_CART_COOKIE = "__Host-cart";

/** Storefront cookies are SameSite=Lax (§7); the admin panel will use its own Strict cookie. */
export const BASE_COOKIE_OPTIONS = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  signed: true,
} as const;

export async function registerCookies(app: FastifyInstance, secret: string): Promise<void> {
  await app.register(cookie, { secret, hook: "onRequest" });
}

/** The session token from a correctly signed cookie, or undefined. */
export function readSessionToken(request: FastifyRequest): string | undefined {
  const raw = request.cookies[SESSION_COOKIE];
  if (!raw) return undefined;
  const unsigned = request.unsignCookie(raw);
  return unsigned.valid && unsigned.value ? unsigned.value : undefined;
}

/** "Remember me" sessions persist across browser restarts; others end with the browser session. */
export function setSessionCookie(reply: FastifyReply, token: string, record: SessionRecord): void {
  reply.setCookie(SESSION_COOKIE, token, {
    ...BASE_COOKIE_OPTIONS,
    ...(record.remember
      ? { maxAge: Math.floor((record.absoluteExpiresAt - record.createdAt) / 1000) }
      : {}),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, BASE_COOKIE_OPTIONS);
}

/** The guest cart token from a correctly signed cookie, or undefined. */
export function readGuestCartToken(request: FastifyRequest): string | undefined {
  const raw = request.cookies[GUEST_CART_COOKIE];
  if (!raw) return undefined;
  const unsigned = request.unsignCookie(raw);
  return unsigned.valid && unsigned.value ? unsigned.value : undefined;
}

export function setGuestCartCookie(reply: FastifyReply, token: string, maxAgeMs: number): void {
  reply.setCookie(GUEST_CART_COOKIE, token, {
    ...BASE_COOKIE_OPTIONS,
    maxAge: Math.floor(maxAgeMs / 1000),
  });
}

export function clearGuestCartCookie(reply: FastifyReply): void {
  reply.clearCookie(GUEST_CART_COOKIE, BASE_COOKIE_OPTIONS);
}
