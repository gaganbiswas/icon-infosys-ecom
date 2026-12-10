/** /v1/wishlist: the signed-in customer's wishlist (§5.5). Changes need the X-CSRF-Token header. */
import {
  putWishlistItemRequestSchema,
  variantParamsSchema,
  wishlistResponseSchema,
} from "@icon/shared/cart";
import type { FastifyPluginCallback, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { unauthenticated } from "../auth/routes.ts";
import type { WishlistService } from "./service.ts";

export interface WishlistRoutesOptions {
  wishlist: WishlistService;
  currentUserId: (request: FastifyRequest) => Promise<string | null>;
}

const MINUTE = 60_000;
const writeLimit = { rateLimit: { max: 120, timeWindow: MINUTE } } as const;

export const wishlistRoutes: FastifyPluginCallback<WishlistRoutesOptions> = (
  instance,
  options,
  done,
) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { wishlist, currentUserId } = options;
  const tags = ["wishlist"];
  const security = [{ session: [] }];

  app.addHook("onSend", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  const userId = async (request: FastifyRequest): Promise<string> => {
    const id = await currentUserId(request);
    if (id === null) throw unauthenticated();
    return id;
  };

  app.get(
    "/",
    { schema: { tags, security, response: { 200: wishlistResponseSchema } } },
    async (request) => wishlist.list(await userId(request)),
  );

  app.put(
    "/items/:variantId",
    {
      config: writeLimit,
      schema: {
        tags,
        security,
        params: variantParamsSchema,
        body: putWishlistItemRequestSchema,
        response: { 200: wishlistResponseSchema },
      },
    },
    async (request) =>
      wishlist.put(await userId(request), request.params.variantId, request.body.notifyWhenInStock),
  );

  app.delete(
    "/items/:variantId",
    {
      config: writeLimit,
      schema: {
        tags,
        security,
        params: variantParamsSchema,
        response: { 200: wishlistResponseSchema },
      },
    },
    async (request) => wishlist.remove(await userId(request), request.params.variantId),
  );
  done();
};
