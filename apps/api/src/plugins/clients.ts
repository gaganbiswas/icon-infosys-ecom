/**
 * Postgres (via Prisma) and Redis clients, configured for the failure modes in CLAUDE.md §15.
 * Created once in server.ts and injected into the app, so tests can pass their own.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { Redis } from "ioredis";
import { PrismaClient } from "../generated/prisma/client.ts";
import type { Config } from "../config.ts";

export type Database = PrismaClient;
export type Cache = Redis;

export function createDatabase(config: Pick<Config, "databaseUrl">): Database {
  const adapter = new PrismaPg({
    connectionString: config.databaseUrl,
    // Per replica; total across replicas must stay below Postgres max_connections (§15.1).
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  return new PrismaClient({ adapter });
}

export function createCache(
  config: Pick<Config, "redisUrl">,
  onError: (error: Error) => void,
): Cache {
  const cache = new Redis(config.redisUrl, {
    // Connect in the background; readiness reports the state rather than blocking start-up.
    lazyConnect: false,
    connectTimeout: 5_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
    // Fail fast while disconnected instead of queueing: auth fails closed and reads fall back to the
    // database (§15.4), rather than hanging.
    enableOfflineQueue: false,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  // ioredis keeps reconnecting by itself; without a listener each failure is an unhandled 'error'.
  cache.on("error", onError);
  return cache;
}

/** Quit cleanly if connected; otherwise drop the socket so shutdown never waits on a dead server. */
export async function closeCache(cache: Cache): Promise<void> {
  if (cache.status === "ready") {
    await cache.quit();
  } else {
    cache.disconnect();
  }
}
