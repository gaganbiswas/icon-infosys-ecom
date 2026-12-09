import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url (43 characters): sessions, email verification, password reset (§7). */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Tokens are stored and looked up only by their SHA-256 (§7), never in the clear. */
export function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash("sha256").update(token, "utf8").digest());
}

export function hashTokenHex(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * A stable, non-reversible key for per-account counters in Redis, so keys never contain an email
 * address. Inputs are already normalised (trimmed, lower-case).
 */
export function accountKey(email: string): string {
  return createHash("sha256").update(`account:${email}`, "utf8").digest("hex");
}
