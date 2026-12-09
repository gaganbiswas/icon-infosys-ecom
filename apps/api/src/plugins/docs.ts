/**
 * OpenAPI generated from the routes' Zod schemas (§8), served at /v1/docs/openapi.json outside
 * production only. Must be registered before the routes it documents.
 */
import swagger from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import { jsonSchemaTransform } from "fastify-type-provider-zod";
import { BRAND } from "@icon/shared/brand";

export async function registerDocs(app: FastifyInstance, enabled: boolean): Promise<void> {
  if (!enabled) return;
  await app.register(swagger, {
    openapi: {
      info: { title: `${BRAND.name} API`, version: "1" },
      components: {
        securitySchemes: {
          session: { type: "apiKey", in: "cookie", name: "__Host-sid" },
          csrf: { type: "apiKey", in: "header", name: "X-CSRF-Token" },
        },
      },
    },
    transform: jsonSchemaTransform,
  });
  app.get("/v1/docs/openapi.json", { schema: { hide: true } }, async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return app.swagger();
  });
}
