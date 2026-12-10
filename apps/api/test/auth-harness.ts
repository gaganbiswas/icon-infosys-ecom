/**
 * Builds the real app against the *_test database and the test Redis database, with a controllable
 * clock, recorded delays and emails, and awaitable background work; plus a tiny cookie-keeping
 * "browser" over app.inject.
 */
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { pino } from "pino";
import { buildApp } from "../src/app.ts";
import type { AppDependencies } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import type { BreachedPasswordChecker } from "../src/lib/breached-passwords.ts";
import { createStorage } from "../src/lib/storage.ts";
import { SESSION_POLICY, SessionStore } from "../src/modules/auth/sessions.ts";
import type { SessionPolicy } from "../src/modules/auth/sessions.ts";
import { LOGIN_POLICY, LoginThrottle } from "../src/modules/auth/throttle.ts";
import type { LoginPolicy } from "../src/modules/auth/throttle.ts";
import type { EmailQueue } from "../src/modules/notifications/queue.ts";
import { createCache, createDatabase } from "../src/plugins/clients.ts";
import type { Cache } from "../src/plugins/clients.ts";
import { recordingEmails, validEnv } from "./helpers.ts";
import type { IntegrationEnv } from "./integration-env.ts";

/** Passwords the fake breach checker reports as breached. */
export const BREACHED_PASSWORD = "password1234";

export const fakeBreachChecker: BreachedPasswordChecker = {
  isBreached: (password) => Promise.resolve(password === BREACHED_PASSWORD),
};

/** The offline queue is disabled (fail fast), so wait for the connection before sending commands. */
export async function connected(cache: Cache): Promise<Cache> {
  if (cache.status === "ready") return cache;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Redis did not become ready within 5 s. Is `npm run infra:up` running?"));
    }, 5_000);
    cache.once("ready", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return cache;
}

/** Real time plus an offset that tests can move forward. */
export class TestClock {
  offsetMs = 0;
  nowMs = (): number => Date.now() + this.offsetMs;
  now = (): Date => new Date(this.nowMs());
  advance(ms: number): void {
    this.offsetMs += ms;
  }
}

export interface AuthHarness {
  app: FastifyInstance;
  cache: Cache;
  clock: TestClock;
  emails: ReturnType<typeof recordingEmails>;
  /** Progressive sign-in delays the service asked for, instead of sleeping. */
  delays: number[];
  /** Waits for work the service deferred until after its response. */
  settle: () => Promise<void>;
}

export async function startAuthApp(
  env: IntegrationEnv,
  options: {
    redisUrl?: string;
    sessionPolicy?: SessionPolicy;
    loginPolicy?: LoginPolicy;
    emails?: EmailQueue;
    waitForRedis?: boolean;
    /** Extra environment, e.g. MEDIA_DIR. */
    env?: Record<string, string>;
  } = {},
): Promise<AuthHarness> {
  const config = loadConfig(
    validEnv({
      DATABASE_URL: env.databaseUrl,
      REDIS_URL: options.redisUrl ?? env.redisUrl,
      ...options.env,
    }),
  );
  const cache = createCache(config, () => undefined);
  if (options.waitForRedis ?? true) await connected(cache);
  const clock = new TestClock();
  const emails = recordingEmails();
  const delays: number[] = [];
  const pending: Promise<void>[] = [];
  const deps: AppDependencies = {
    config,
    db: createDatabase(config),
    cache,
    logger: pino({ level: "silent" }),
    emails: options.emails ?? emails,
    breachChecker: fakeBreachChecker,
    storage: createStorage(config.storage),
    authOverrides: {
      now: clock.now,
      sleep: (ms) => {
        delays.push(ms);
        return Promise.resolve();
      },
      defer: (task) => {
        pending.push(task());
      },
      sessions: new SessionStore(cache, options.sessionPolicy ?? SESSION_POLICY, clock.nowMs),
      throttle: new LoginThrottle(cache, options.loginPolicy ?? LOGIN_POLICY),
    },
  };
  const app = await buildApp(deps);
  return {
    app,
    cache,
    clock,
    emails,
    delays,
    settle: async () => {
      await Promise.all(pending.splice(0));
    },
  };
}

interface RequestOptions {
  payload?: unknown;
  /** Send a fresh CSRF token (default for state-changing methods). */
  csrf?: boolean;
  headers?: Record<string, string>;
}

/** Keeps cookies between requests, like a browser, and fetches CSRF tokens as the storefront will. */
export class Browser {
  readonly cookies = new Map<string, string>();
  private readonly app: FastifyInstance;
  private readonly ip: string;

  constructor(app: FastifyInstance, ip = "127.0.0.1") {
    this.app = app;
    this.ip = ip;
  }

  async csrfToken(): Promise<string> {
    const res = await this.send("GET", "/v1/auth/csrf", {});
    return res.json<{ token: string }>().token;
  }

  get(url: string, options: RequestOptions = {}): Promise<LightMyRequestResponse> {
    return this.send("GET", url, options);
  }

  post(url: string, options: RequestOptions = {}): Promise<LightMyRequestResponse> {
    return this.write("POST", url, options);
  }

  put(url: string, options: RequestOptions = {}): Promise<LightMyRequestResponse> {
    return this.write("PUT", url, options);
  }

  delete(url: string, options: RequestOptions = {}): Promise<LightMyRequestResponse> {
    return this.write("DELETE", url, options);
  }

  private async write(
    method: "POST" | "PUT" | "DELETE",
    url: string,
    options: RequestOptions,
  ): Promise<LightMyRequestResponse> {
    const headers = { ...options.headers };
    if (options.csrf ?? true) headers["x-csrf-token"] = await this.csrfToken();
    return this.send(method, url, { ...options, headers });
  }

  private async send(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    options: RequestOptions,
  ): Promise<LightMyRequestResponse> {
    const res = await this.app.inject({
      method,
      url,
      remoteAddress: this.ip,
      cookies: Object.fromEntries(this.cookies),
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.payload === undefined ? {} : { payload: options.payload as object }),
    });
    for (const cookie of res.cookies as { name: string; value: string; expires?: Date }[]) {
      const expired = cookie.expires !== undefined && cookie.expires.getTime() <= Date.now();
      if (cookie.value === "" || expired) this.cookies.delete(cookie.name);
      else this.cookies.set(cookie.name, cookie.value);
    }
    return res;
  }
}

/** The token in the most recent email link of a kind (links carry it in the URL fragment). */
export function tokenFrom(harness: AuthHarness, kind: "verify-email" | "password-reset"): string {
  const job = harness.emails.sent.findLast((email) => email.kind === kind);
  if (!job || !("link" in job)) throw new Error(`no ${kind} email was sent`);
  const token = new URL(job.link).hash.replace(/^#token=/, "");
  if (!token) throw new Error("email link has no token");
  return token;
}
