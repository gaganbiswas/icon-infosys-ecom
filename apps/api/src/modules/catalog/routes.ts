/**
 * /v1/catalog: public storefront catalogue (§5.3). Read-only, cacheable, no session needed.
 * Catalogue writes are admin routes (Milestone 8).
 */
import {
  brandListResponseSchema,
  categoryResponseSchema,
  categoryTreeResponseSchema,
  compareQuerySchema,
  compareResponseSchema,
  productDetailSchema,
  productListQuerySchema,
  productPageSchema,
  reviewListQuerySchema,
  reviewPageSchema,
  slugParamsSchema,
} from "@icon/shared/catalog";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { registerPublicCaching } from "../../plugins/public-cache.ts";
import type { ReviewService } from "../reviews/service.ts";
import type { SearchService } from "../search/service.ts";
import type { CatalogService } from "./service.ts";

export interface CatalogRoutesOptions {
  catalog: CatalogService;
  search: SearchService;
  reviews: ReviewService;
}

export const catalogRoutes: FastifyPluginAsync<CatalogRoutesOptions> = async (
  instance,
  options,
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { catalog, search, reviews } = options;
  await registerPublicCaching(instance);
  const tags = ["catalog"];

  app.get("/categories", { schema: { tags, response: { 200: categoryTreeResponseSchema } } }, () =>
    catalog.categoryTree(),
  );

  app.get(
    "/categories/:slug",
    { schema: { tags, params: slugParamsSchema, response: { 200: categoryResponseSchema } } },
    (request) => catalog.category(request.params.slug),
  );

  app.get("/brands", { schema: { tags, response: { 200: brandListResponseSchema } } }, () =>
    catalog.brands(),
  );

  app.get(
    "/products",
    {
      schema: { tags, querystring: productListQuerySchema, response: { 200: productPageSchema } },
    },
    (request) => search.list(request.query),
  );

  app.get(
    "/products/:slug",
    {
      // Carries live stock: keep shared caches short.
      config: { publicMaxAge: 30 },
      schema: { tags, params: slugParamsSchema, response: { 200: productDetailSchema } },
    },
    (request) => catalog.product(request.params.slug),
  );

  app.get(
    "/products/:slug/reviews",
    {
      schema: {
        tags,
        params: slugParamsSchema,
        querystring: reviewListQuerySchema,
        response: { 200: reviewPageSchema },
      },
    },
    (request) => reviews.list(request.params.slug, request.query),
  );

  app.get(
    "/compare",
    {
      schema: { tags, querystring: compareQuerySchema, response: { 200: compareResponseSchema } },
    },
    (request) => catalog.compare(request.query.id),
  );
};
