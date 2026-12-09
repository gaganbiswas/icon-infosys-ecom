/**
 * /healthz (liveness: the process serves HTTP) and /readyz (readiness: Postgres and Redis respond),
 * CLAUDE.md §10. Nginx and Docker use these; they are not versioned under /v1.
 */
import type { FastifyPluginCallback } from "fastify";
import { checkReadiness } from "./service.ts";
import type { ReadinessCheck } from "./service.ts";

export interface HealthRoutesOptions {
  checks: readonly ReadinessCheck[];
}

export const healthRoutes: FastifyPluginCallback<HealthRoutesOptions> = (app, { checks }, done) => {
  // Probed by Docker and Nginx: never rate-limited.
  const options = { config: { rateLimit: false } } as const;

  app.get("/healthz", options, async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { status: "ok" };
  });

  app.get("/readyz", options, async (request, reply) => {
    const result = await checkReadiness(checks);
    reply.header("cache-control", "no-store");
    if (!result.ready) {
      request.log.warn({ checks: result.checks }, "not ready");
      reply.code(503);
    }
    // Names and ok/fail only; never error details.
    return { status: result.ready ? "ok" : "unavailable", checks: result.checks };
  });

  done();
};
