import { Writable } from "node:stream";
import { pino } from "pino";
import type { Logger } from "pino";
import { buildApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import type { Config } from "../src/config.ts";
import { noBreachCheck } from "../src/lib/breached-passwords.ts";
import { createStorage } from "../src/lib/storage.ts";
import { loggerOptions } from "../src/logger.ts";
import type { EmailJob } from "../src/modules/notifications/emails.ts";
import type { EmailQueue } from "../src/modules/notifications/queue.ts";
import type { Cache, Database } from "../src/plugins/clients.ts";

/** An email queue that records jobs instead of sending them. */
export function recordingEmails(): EmailQueue & { sent: EmailJob[] } {
  const sent: EmailJob[] = [];
  return {
    sent,
    enqueue: (job) => {
      sent.push(job);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  };
}

/** A complete, valid development environment. Tests override individual keys. */
export function validEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    PORT: "4000",
    DATABASE_URL: "postgresql://icon_app:app-password@127.0.0.1:5432/icon_infosys",
    REDIS_URL: "redis://:redis-password@127.0.0.1:6379/0",
    SESSION_SECRET: "s".repeat(48),
    CSRF_SECRET: "c".repeat(48),
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    STOREFRONT_URL: "http://localhost:3000",
    ADMIN_URL: "http://localhost:5174",
    API_URL: "http://localhost:4000",
    CORS_ORIGINS: "http://localhost:3000,http://localhost:5174",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "1025",
    MAIL_FROM: "Icon Infosys <no-reply@localhost>",
    PAYMENT_PROVIDER: "mock",
    STORAGE_DRIVER: "local",
    ...overrides,
  };
}

export function testConfig(overrides: Record<string, string | undefined> = {}): Config {
  return loadConfig(validEnv(overrides));
}

/** A pino logger using the app's real options, writing JSON lines into `lines`. */
export function capturingLogger(config: Config): { logger: Logger; lines: () => string[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString("utf8"));
      callback();
    },
  });
  const logger = pino({ ...loggerOptions({ ...config, env: "test" }), level: "trace" }, stream);
  return { logger, lines: () => chunks.join("").split("\n").filter(Boolean) };
}

export interface FakeClients {
  db: Database;
  cache: Cache;
  calls: { dbDisconnect: number; cacheQuit: number };
}

/** Minimal stand-ins for Prisma and ioredis: only what the app touches, with controllable health. */
export function fakeClients(
  health: { db?: () => Promise<unknown>; cache?: () => Promise<unknown> } = {},
): FakeClients {
  const calls = { dbDisconnect: 0, cacheQuit: 0 };
  const db = {
    $queryRaw: () => (health.db ?? (() => Promise.resolve([{ "?column?": 1 }])))(),
    $disconnect: () => {
      calls.dbDisconnect++;
      return Promise.resolve();
    },
  };
  const cache: Record<string, unknown> = {
    status: "ready",
    // The rate-limit store defines Lua commands; the fake counts every request as the first.
    defineCommand(name: string) {
      cache[name] = (...args: unknown[]) => {
        const callback = args.at(-1) as (error: null, result: [number, number]) => void;
        callback(null, [1, 60_000]);
      };
    },
    ping: () => (health.cache ?? (() => Promise.resolve("PONG")))(),
    quit: () => {
      calls.cacheQuit++;
      return Promise.resolve("OK");
    },
    disconnect: () => undefined,
  };
  // Test doubles: only the members above are used by the app under test.
  return { db: db as unknown as Database, cache: cache as unknown as Cache, calls };
}

export async function testApp(
  options: {
    config?: Config;
    clients?: FakeClients;
    logger?: Logger;
  } = {},
) {
  const config = options.config ?? testConfig();
  const clients = options.clients ?? fakeClients();
  const logger = options.logger ?? pino({ level: "silent" });
  const app = await buildApp({
    config,
    db: clients.db,
    cache: clients.cache,
    logger,
    emails: recordingEmails(),
    breachChecker: noBreachCheck,
    storage: createStorage(config.storage),
  });
  return { app, config, clients };
}
