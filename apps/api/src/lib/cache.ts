/**
 * Read-through JSON cache in Redis for hot storefront reads (§9). It never fails a request: if
 * Redis is down or slow the loader runs against the database instead (§15.4), and write errors
 * are only logged. Keys share a namespace so admin writes can drop them all at once.
 */
import type { FastifyBaseLogger } from "fastify";
import type { z } from "zod";
import type { Cache } from "../plugins/clients.ts";

export interface JsonCache {
  /** The cached value for `key`, else the loader's result (then cached for `ttlSeconds`). */
  getOrLoad<T>(
    key: string,
    ttlSeconds: number,
    schema: z.ZodType<T>,
    load: () => Promise<T>,
  ): Promise<T>;
  /** Removes every key in the namespace. */
  invalidateAll(): Promise<void>;
}

export function redisJsonCache(
  redis: Cache,
  namespace: string,
  logger: Pick<FastifyBaseLogger, "warn">,
): JsonCache {
  const prefix = `${namespace}:`;
  const ready = () => redis.status === "ready";

  async function read(key: string): Promise<string | null> {
    if (!ready()) return null;
    try {
      return await redis.get(prefix + key);
    } catch (error) {
      logger.warn({ err: error }, "cache read failed; using the database");
      return null;
    }
  }

  return {
    async getOrLoad(key, ttlSeconds, schema, load) {
      const raw = await read(key);
      if (raw !== null) {
        // Validated, so a stale shape left behind by an older release is treated as a miss.
        const parsed = schema.safeParse(safeJson(raw));
        if (parsed.success) return parsed.data;
      }
      const value = await load();
      if (ready()) {
        redis.set(prefix + key, JSON.stringify(value), "EX", ttlSeconds).catch((error: unknown) => {
          logger.warn({ err: error }, "cache write failed");
        });
      }
      return value;
    },

    async invalidateAll() {
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 500);
        if (keys.length > 0) await redis.unlink(...keys);
        cursor = next;
      } while (cursor !== "0");
    },
  };
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
