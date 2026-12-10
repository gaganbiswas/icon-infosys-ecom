/** /v1/search: product search and search-as-you-type (§5.4). Public and cacheable. */
import {
  autocompleteQuerySchema,
  autocompleteResponseSchema,
  searchPageSchema,
  searchQuerySchema,
} from "@icon/shared/catalog";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { registerPublicCaching } from "../../plugins/public-cache.ts";
import type { SearchService } from "./service.ts";

export interface SearchRoutesOptions {
  search: SearchService;
}

const MINUTE = 60_000;

export const searchRoutes: FastifyPluginAsync<SearchRoutesOptions> = async (instance, options) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { search } = options;
  await registerPublicCaching(instance);
  const tags = ["search"];

  app.get(
    "/",
    {
      // Stricter than the global limit (§7); storefront reads fail open if Redis is down (§15.4).
      config: { rateLimit: { max: 60, timeWindow: MINUTE } },
      schema: { tags, querystring: searchQuerySchema, response: { 200: searchPageSchema } },
    },
    (request) => search.search(request.query),
  );

  app.get(
    "/autocomplete",
    {
      // Typing fires one request per pause; the storefront debounces (§5.4).
      config: { rateLimit: { max: 120, timeWindow: MINUTE } },
      schema: {
        tags,
        querystring: autocompleteQuerySchema,
        response: { 200: autocompleteResponseSchema },
      },
    },
    (request) => search.autocomplete(request.query.q),
  );
};
