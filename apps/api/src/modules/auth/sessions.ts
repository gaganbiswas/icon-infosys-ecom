/**
 * Server-side sessions in Redis (§2, §5.1). The browser holds only an opaque random token; Redis
 * stores the session under the token's SHA-256, so a Redis dump cannot be replayed as cookies.
 *
 *   sess:<sha256>     JSON record, TTL = idle timeout (slides on use, capped by the absolute limit)
 *   usess:<userId>    set of the user's session hashes, for "log out of all devices"
 */
import { z } from "zod";
import { serviceUnavailable } from "../../lib/errors.ts";
import { generateToken, hashTokenHex } from "../../lib/tokens.ts";
import type { Cache } from "../../plugins/clients.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface SessionPolicy {
  idleMs: number;
  absoluteMs: number;
  rememberIdleMs: number;
  rememberAbsoluteMs: number;
}

/** Storefront: 30 min idle, 12 h absolute; "remember me" extends both to 30 days (§5.1). */
export const SESSION_POLICY: SessionPolicy = {
  idleMs: 30 * MINUTE,
  absoluteMs: 12 * 60 * MINUTE,
  rememberIdleMs: 30 * DAY,
  rememberAbsoluteMs: 30 * DAY,
};

const recordSchema = z.object({
  userId: z.uuid(),
  createdAt: z.number().int(),
  absoluteExpiresAt: z.number().int(),
  remember: z.boolean(),
});

export type SessionRecord = z.infer<typeof recordSchema>;

const sessionKey = (hash: string) => `sess:${hash}`;
const userKey = (userId: string) => `usess:${userId}`;

export class SessionStore {
  readonly policy: SessionPolicy;
  private readonly redis: Cache;
  private readonly now: () => number;

  constructor(redis: Cache, policy: SessionPolicy = SESSION_POLICY, now: () => number = Date.now) {
    this.redis = redis;
    this.policy = policy;
    this.now = now;
  }

  private idleMs(record: SessionRecord): number {
    return record.remember ? this.policy.rememberIdleMs : this.policy.idleMs;
  }

  async create(
    userId: string,
    remember: boolean,
  ): Promise<{ token: string; record: SessionRecord }> {
    const token = generateToken();
    const hash = hashTokenHex(token);
    const createdAt = this.now();
    const record: SessionRecord = {
      userId,
      createdAt,
      absoluteExpiresAt:
        createdAt + (remember ? this.policy.rememberAbsoluteMs : this.policy.absoluteMs),
      remember,
    };
    const ttl = Math.min(this.idleMs(record), record.absoluteExpiresAt - createdAt);
    await this.run(
      this.redis
        .multi()
        .set(sessionKey(hash), JSON.stringify(record), "PX", ttl)
        .sadd(userKey(userId), hash)
        .pexpire(userKey(userId), this.policy.rememberAbsoluteMs)
        .exec(),
    );
    return { token, record };
  }

  /** The live session for a token, sliding its idle timeout; null if unknown or expired. */
  async get(token: string): Promise<SessionRecord | null> {
    const hash = hashTokenHex(token);
    const raw = await this.run(this.redis.get(sessionKey(hash)));
    if (raw === null) return null;
    const parsed = recordSchema.safeParse(safeJson(raw));
    const now = this.now();
    if (!parsed.success || now >= parsed.data.absoluteExpiresAt) {
      await this.run(this.redis.del(sessionKey(hash)));
      return null;
    }
    const record = parsed.data;
    await this.run(
      this.redis.pexpire(
        sessionKey(hash),
        Math.min(this.idleMs(record), record.absoluteExpiresAt - now),
      ),
    );
    return record;
  }

  async destroy(token: string): Promise<void> {
    const hash = hashTokenHex(token);
    const raw = await this.run(this.redis.get(sessionKey(hash)));
    const parsed = raw === null ? undefined : recordSchema.safeParse(safeJson(raw));
    const transaction = this.redis.multi().del(sessionKey(hash));
    if (parsed?.success) transaction.srem(userKey(parsed.data.userId), hash);
    await this.run(transaction.exec());
  }

  /** "Log out of all devices", password reset, disabled account (§5.1, §15.3). */
  async destroyAllForUser(userId: string): Promise<void> {
    const hashes = await this.run(this.redis.smembers(userKey(userId)));
    const transaction = this.redis.multi();
    for (const hash of hashes) transaction.del(sessionKey(hash));
    transaction.del(userKey(userId));
    await this.run(transaction.exec());
  }

  private async run<T>(operation: Promise<T>): Promise<T> {
    let result: T;
    try {
      result = await operation;
    } catch (error) {
      throw serviceUnavailable(error);
    }
    // MULTI/EXEC reports per-command errors in its result instead of rejecting.
    if (Array.isArray(result) && result.some((entry) => Array.isArray(entry) && entry[0])) {
      throw serviceUnavailable(result);
    }
    return result;
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
