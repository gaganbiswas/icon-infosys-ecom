/**
 * Integration: the real Postgres and Redis from infra/compose.dev.yml (`npm run infra:up`),
 * using the dedicated test database (see test/integration-env.ts).
 */
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { createCache, createDatabase } from "../src/plugins/clients.ts";
import type { Cache, Database } from "../src/plugins/clients.ts";
import { noBreachCheck } from "../src/lib/breached-passwords.ts";
import { createStorage } from "../src/lib/storage.ts";
import { recordingEmails, validEnv } from "./helpers.ts";
import { integrationEnv } from "./integration-env.ts";

const env = integrationEnv();
const config = loadConfig(validEnv({ DATABASE_URL: env.databaseUrl, REDIS_URL: env.redisUrl }));

/** The offline queue is disabled (fail fast), so wait for the connection before sending commands. */
async function connected(cache: Cache): Promise<Cache> {
  if (cache.status !== "ready") {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Redis did not become ready within 5 s"));
      }, 5_000);
      cache.once("ready", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  return cache;
}
let db: Database;
let cache: Cache;

beforeAll(async () => {
  db = createDatabase(config);
  cache = createCache(config, () => undefined);
  try {
    await Promise.all([db.$queryRaw`SELECT 1`, connected(cache).then((c) => c.ping())]);
  } catch (error) {
    throw new Error("Postgres or Redis is not reachable. Start them with `npm run infra:up`.", {
      cause: error,
    });
  }
});

afterAll(async () => {
  await db.$disconnect();
  cache.disconnect();
});

describe("readiness against real services", () => {
  it("GET /readyz is 200 when Postgres and Redis are up", async () => {
    // buildApp's onClose would disconnect the shared clients, so give it its own pair.
    const appDb = createDatabase(config);
    const appCache = createCache(config, () => undefined);
    const app = await buildApp({
      config,
      db: appDb,
      cache: appCache,
      logger: pino({ level: "silent" }),
      emails: recordingEmails(),
      breachChecker: noBreachCheck,
      storage: createStorage(config.storage),
    });
    try {
      await connected(appCache);
      const res = await app.inject({ method: "GET", url: "/readyz" });
      expect(res.json()).toEqual({ status: "ok", checks: { database: "ok", redis: "ok" } });
      expect(res.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});

describe("database roles (CLAUDE.md §6)", () => {
  it("the API connects as a non-superuser", async () => {
    const rows = await db.$queryRaw<
      { rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean }[]
    >`
      SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user`;
    expect(rows).toEqual([{ rolsuper: false, rolcreaterole: false, rolcreatedb: false }]);
  });

  it("the API role cannot run DDL", async () => {
    await expect(db.$executeRaw`CREATE TABLE ddl_probe (id int)`).rejects.toThrow(
      /permission denied/i,
    );
  });

  it("the API role has server-side timeouts", async () => {
    const [row] = await db.$queryRaw<{ statement_timeout: string }[]>`SHOW statement_timeout`;
    expect(row?.statement_timeout).toBe("5s");
  });
});
