/** /v1/content: public storefront content (§5.9). Cacheable, no session needed. */
import { posterListResponseSchema, posterQuerySchema } from "@icon/shared/content";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { registerPublicCaching } from "../../plugins/public-cache.ts";
import type { ContentService } from "./service.ts";

export interface ContentRoutesOptions {
  content: ContentService;
}

export const contentRoutes: FastifyPluginAsync<ContentRoutesOptions> = async (
  instance,
  options,
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  await registerPublicCaching(instance);

  app.get(
    "/posters",
    {
      schema: {
        tags: ["content"],
        querystring: posterQuerySchema,
        response: { 200: posterListResponseSchema },
      },
    },
    (request) => options.content.posters(request.query),
  );
};
