/** Integration: the Redis session store and attempt counters (§5.1) against the test Redis. */
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { hashTokenHex } from "../src/lib/tokens.ts";
import { SESSION_POLICY, SessionStore } from "../src/modules/auth/sessions.ts";
import {
  LOGIN_POLICY,
  LoginThrottle,
  SendLimiter,
  loginDelayMs,
} from "../src/modules/auth/throttle.ts";
import { createCache } from "../src/plugins/clients.ts";
import type { Cache } from "../src/plugins/clients.ts";
import { TestClock, connected } from "./auth-harness.ts";
import { validEnv } from "./helpers.ts";
import { integrationEnv } from "./integration-env.ts";

const env = integrationEnv();
let redis: Cache;

beforeAll(async () => {
  redis = await connected(
    createCache(loadConfig(validEnv({ REDIS_URL: env.redisUrl })), () => undefined),
  );
});
afterAll(() => {
  redis.disconnect();
});
beforeEach(async () => {
  await redis.flushdb();
});

describe("SessionStore", () => {
  it("stores only the token's hash, never the token", async () => {
    const store = new SessionStore(redis);
    const userId = randomUUID();
    const { token } = await store.create(userId, false);
    const keys = await redis.keys("*");
    expect(keys.sort()).toEqual([`sess:${hashTokenHex(token)}`, `usess:${userId}`].sort());
    expect(JSON.stringify(await redis.get(`sess:${hashTokenHex(token)}`))).not.toContain(token);
  });

  it("sets the idle timeout as the TTL, and remember-me sessions last 30 days", async () => {
    const store = new SessionStore(redis);
    const normal = await store.create(randomUUID(), false);
    const remembered = await store.create(randomUUID(), true);
    const ttl = (token: string) => redis.pttl(`sess:${hashTokenHex(token)}`);
    expect(await ttl(normal.token)).toBeGreaterThan(SESSION_POLICY.idleMs - 5_000);
    expect(await ttl(normal.token)).toBeLessThanOrEqual(SESSION_POLICY.idleMs);
    expect(await ttl(remembered.token)).toBeGreaterThan(SESSION_POLICY.rememberIdleMs - 5_000);
  });

  it("expires idle sessions and slides the timeout on use", async () => {
    const store = new SessionStore(redis, { ...SESSION_POLICY, idleMs: 400 });
    const active = await store.create(randomUUID(), false);
    const idle = await store.create(randomUUID(), false);
    for (let i = 0; i < 3; i++) {
      await delay(200);
      expect(await store.get(active.token)).not.toBeNull();
    }
    expect(await store.get(idle.token)).toBeNull();
  });

  it("never extends a session past its absolute limit", async () => {
    const clock = new TestClock();
    const store = new SessionStore(redis, SESSION_POLICY, clock.nowMs);
    const { token } = await store.create(randomUUID(), false);
    clock.advance(SESSION_POLICY.absoluteMs - 1_000);
    expect(await store.get(token)).not.toBeNull();
    // Sliding never pushes the TTL beyond the remaining absolute lifetime.
    expect(await redis.pttl(`sess:${hashTokenHex(token)}`)).toBeLessThanOrEqual(1_000);
    clock.advance(1_000);
    expect(await store.get(token)).toBeNull();
    expect(await redis.exists(`sess:${hashTokenHex(token)}`)).toBe(0);
  });

  it("treats corrupt records as no session and deletes them", async () => {
    const store = new SessionStore(redis);
    await redis.set(`sess:${hashTokenHex("forged")}`, '{"userId":"admin"}');
    expect(await store.get("forged")).toBeNull();
    expect(await redis.exists(`sess:${hashTokenHex("forged")}`)).toBe(0);
  });

  it("destroys one session or all of a user's sessions", async () => {
    const store = new SessionStore(redis);
    const userId = randomUUID();
    const other = await store.create(randomUUID(), false);
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => store.create(userId, false)));
    await store.destroy(a?.token ?? "");
    expect(await store.get(a?.token ?? "")).toBeNull();
    expect(await store.get(b?.token ?? "")).not.toBeNull();
    await store.destroyAllForUser(userId);
    expect(await store.get(b?.token ?? "")).toBeNull();
    expect(await store.get(c?.token ?? "")).toBeNull();
    expect(await store.get(other.token)).not.toBeNull();
    expect(await redis.exists(`usess:${userId}`)).toBe(0);
  });

  it("turns Redis failures into 503s", async () => {
    const dead = createCache({ redisUrl: "redis://127.0.0.1:1/1" }, () => undefined);
    try {
      await expect(new SessionStore(dead).get("x")).rejects.toMatchObject({
        statusCode: 503,
        code: "SERVICE_UNAVAILABLE",
      });
    } finally {
      dead.disconnect();
    }
  });
});

describe("LoginThrottle", () => {
  it("delays progressively after the free attempts, capped", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((n) => loginDelayMs(n))).toEqual([
      0, 0, 0, 250, 500, 1000, 2000, 4000, 4000,
    ]);
  });

  it("locks after the maximum failures and reports the lock exactly once", async () => {
    const throttle = new LoginThrottle(redis);
    const results = await Promise.all(
      Array.from({ length: LOGIN_POLICY.maxFailures + 5 }, () =>
        throttle.recordFailure("a@example.com"),
      ),
    );
    expect(results.filter((r) => r.lockedNow)).toHaveLength(1);
    const status = await throttle.status("a@example.com");
    expect(status.lockedForMs).toBeGreaterThan(LOGIN_POLICY.lockMs - 5_000);
    expect((await throttle.status("b@example.com")).lockedForMs).toBe(0);
  });

  it("unlocks when the lock expires", async () => {
    const throttle = new LoginThrottle(redis, { ...LOGIN_POLICY, maxFailures: 2, lockMs: 300 });
    await throttle.recordFailure("a@example.com");
    await throttle.recordFailure("a@example.com");
    expect((await throttle.status("a@example.com")).lockedForMs).toBeGreaterThan(0);
    await delay(400);
    expect(await throttle.status("a@example.com")).toEqual({ lockedForMs: 0, failures: 0 });
  });

  it("keeps email addresses out of Redis keys", async () => {
    await new LoginThrottle(redis).recordFailure("anne@example.com");
    await new SendLimiter(redis).allow("password-reset", "anne@example.com");
    for (const key of await redis.keys("*")) expect(key).not.toContain("anne");
  });
});

describe("SendLimiter", () => {
  it("allows a fixed number per address and window, also under concurrency", async () => {
    const limiter = new SendLimiter(redis, 3, 60_000);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => limiter.allow("verify-email", "a@example.com")),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await limiter.allow("verify-email", "b@example.com")).toBe(true);
    expect(await limiter.allow("password-reset", "a@example.com")).toBe(true);
  });
});
