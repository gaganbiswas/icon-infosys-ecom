/**
 * Builds the Fastify app from injected dependencies. No I/O happens here, so tests construct it
 * with their own clients and `app.inject()` (CLAUDE.md §8).
 */
import Fastify, { LogController } from "fastify";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { Config } from "./config.ts";
import { requestIdFrom } from "./logger.ts";
import { healthRoutes } from "./modules/health/routes.ts";
import { closeCache } from "./plugins/clients.ts";
import type { Cache, Database } from "./plugins/clients.ts";
import { registerErrorHandling } from "./plugins/error-handler.ts";
import { registerSecurity } from "./plugins/security.ts";

export interface AppDependencies {
  config: Config;
  db: Database;
  cache: Cache;
  /** A pino logger built from `loggerOptions()`; tests pass a silent or capturing one. */
  logger: FastifyBaseLogger;
}

declare module "fastify" {
  interface FastifyInstance {
    db: Database;
    cache: Cache;
    config: Config;
  }
}

/** JSON bodies stay small; file uploads will use multipart with their own limits (§5.9). */
export const BODY_LIMIT_BYTES = 100 * 1024;

export async function buildApp({
  config,
  db,
  cache,
  logger,
}: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: logger,
    genReqId: (request) => requestIdFrom(request.headers["x-request-id"]),
    logController: new LogController({ requestIdLogLabel: "requestId" }),
    // Trust only the configured number of proxy hops (Nginx) when deriving the client IP.
    trustProxy: (_address, hop) => hop < config.trustProxyHops,
    bodyLimit: BODY_LIMIT_BYTES,
    // Timeouts everywhere (§15.1). Keep-alive outlives Nginx's upstream keep-alive (60 s).
    connectionTimeout: 30_000,
    requestTimeout: 30_000,
    keepAliveTimeout: 65_000,
    return503OnClosing: true,
  });

  app.decorate("config", config);
  app.decorate("db", db);
  app.decorate("cache", cache);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });
  app.addHook("onClose", async () => {
    await Promise.allSettled([db.$disconnect(), closeCache(cache)]);
  });

  registerErrorHandling(app);
  await registerSecurity(app, config);

  await app.register(healthRoutes, {
    checks: [
      { name: "database", run: () => db.$queryRaw`SELECT 1` },
      { name: "redis", run: () => cache.ping() },
    ],
  });

  return app;
}
