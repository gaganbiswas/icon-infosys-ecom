/**
 * Per-account brute-force protection (§5.1) and per-address email send limits, in Redis. Keys use a
 * hash of the email, never the address itself. Counters exist whether or not the account exists,
 * so lockouts and limits reveal nothing about which emails are registered.
 */
import { serviceUnavailable } from "../../lib/errors.ts";
import { accountKey } from "../../lib/tokens.ts";
import type { Cache } from "../../plugins/clients.ts";

const MINUTE = 60_000;

export interface LoginPolicy {
  windowMs: number;
  maxFailures: number;
  lockMs: number;
  /** Failures allowed before each attempt is slowed down. */
  freeAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

/** 10 failures in 15 minutes lock sign-in for 15 minutes; from the 4th, each attempt is delayed. */
export const LOGIN_POLICY: LoginPolicy = {
  windowMs: 15 * MINUTE,
  maxFailures: 10,
  lockMs: 15 * MINUTE,
  freeAttempts: 3,
  baseDelayMs: 250,
  maxDelayMs: 4_000,
};

/** Progressive delay: 0 for the first free attempts, then 250 ms doubling up to 4 s. */
export function loginDelayMs(failures: number, policy: LoginPolicy = LOGIN_POLICY): number {
  if (failures < policy.freeAttempts) return 0;
  const exponent = failures - policy.freeAttempts;
  return Math.min(policy.baseDelayMs * 2 ** exponent, policy.maxDelayMs);
}

async function guarded<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    throw serviceUnavailable(error);
  }
}

export class LoginThrottle {
  readonly policy: LoginPolicy;
  private readonly redis: Cache;

  constructor(redis: Cache, policy: LoginPolicy = LOGIN_POLICY) {
    this.redis = redis;
    this.policy = policy;
  }

  private keys(email: string) {
    const id = accountKey(email);
    return { failures: `login:fail:${id}`, lock: `login:lock:${id}` };
  }

  /** Remaining lock time (0 if not locked) and recent failures. */
  async status(email: string): Promise<{ lockedForMs: number; failures: number }> {
    const keys = this.keys(email);
    const [lockTtl, failures] = await guarded(
      Promise.all([this.redis.pttl(keys.lock), this.redis.get(keys.failures)]),
    );
    return { lockedForMs: Math.max(0, lockTtl), failures: Number(failures ?? 0) };
  }

  /** Counts a failure; `lockedNow` is true only for the failure that starts a lock. */
  async recordFailure(email: string): Promise<{ failures: number; lockedNow: boolean }> {
    const keys = this.keys(email);
    const failures = await guarded(this.redis.incr(keys.failures));
    // Start the window at the first failure only (NX), so it does not slide forever.
    await guarded(this.redis.pexpire(keys.failures, this.policy.windowMs, "NX"));
    if (failures < this.policy.maxFailures) return { failures, lockedNow: false };
    const set = await guarded(this.redis.set(keys.lock, "1", "PX", this.policy.lockMs, "NX"));
    if (set === "OK") await guarded(this.redis.del(keys.failures));
    return { failures, lockedNow: set === "OK" };
  }

  async clear(email: string): Promise<void> {
    await guarded(this.redis.del(this.keys(email).failures));
  }

  /** Lifts a lock early: a successful password reset proves the person controls the account. */
  async unlock(email: string): Promise<void> {
    const keys = this.keys(email);
    await guarded(this.redis.del(keys.lock, keys.failures));
  }
}

/** At most `max` emails of one purpose per address per window; extra requests send nothing. */
export class SendLimiter {
  private readonly redis: Cache;
  private readonly max: number;
  private readonly windowMs: number;

  constructor(redis: Cache, max = 3, windowMs = 60 * MINUTE) {
    this.redis = redis;
    this.max = max;
    this.windowMs = windowMs;
  }

  async allow(purpose: string, email: string): Promise<boolean> {
    const key = `send:${purpose}:${accountKey(email)}`;
    const count = await guarded(this.redis.incr(key));
    await guarded(this.redis.pexpire(key, this.windowMs, "NX"));
    return count <= this.max;
  }
}
