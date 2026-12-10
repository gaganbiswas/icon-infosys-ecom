/**
 * HTTP caching for public catalogue reads (§9): Cache-Control on successful responses, and weak
 * ETags so browsers and Nginx revalidate with 304 Not Modified instead of downloading again.
 * Register inside a route plugin: it applies to that plugin's routes only.
 */
import etag from "@fastify/etag";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyContextConfig {
    /** Seconds browsers and proxies may reuse a public response (default 60). */
    publicMaxAge?: number;
  }
}

export const DEFAULT_PUBLIC_MAX_AGE = 60;

export async function registerPublicCaching(app: FastifyInstance): Promise<void> {
  await app.register(etag, { weak: true });
  app.addHook("onSend", async (request, reply) => {
    if (reply.statusCode !== 200 && reply.statusCode !== 304) return;
    const maxAge = request.routeOptions.config.publicMaxAge ?? DEFAULT_PUBLIC_MAX_AGE;
    reply.header(
      "cache-control",
      `public, max-age=${String(maxAge)}, stale-while-revalidate=${String(maxAge * 5)}`,
    );
  });
}
