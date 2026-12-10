/**
 * /v1/cart: the visitor's basket (§5.5), for guests and signed-in customers alike. Every change
 * needs the X-CSRF-Token header. Responses are never cached.
 */
import {
  addCartItemRequestSchema,
  cartResponseSchema,
  setCartItemRequestSchema,
  variantParamsSchema,
} from "@icon/shared/cart";
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  clearGuestCartCookie,
  readGuestCartToken,
  setGuestCartCookie,
} from "../../plugins/cookies.ts";
import type { CartOwner, CartResult, CartService } from "./service.ts";
import { GUEST_CART_TTL_MS } from "./service.ts";

export interface CartRoutesOptions {
  cart: CartService;
  /** The signed-in customer's ID, or null for guests and expired sessions. */
  currentUserId: (request: FastifyRequest) => Promise<string | null>;
}

const MINUTE = 60_000;
const writeLimit = { rateLimit: { max: 120, timeWindow: MINUTE } } as const;

export const cartRoutes: FastifyPluginCallback<CartRoutesOptions> = (instance, options, done) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { cart, currentUserId } = options;
  const tags = ["cart"];

  app.addHook("onSend", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  const owner = async (request: FastifyRequest): Promise<CartOwner> => ({
    userId: await currentUserId(request),
    guestToken: readGuestCartToken(request),
  });

  const send = (reply: FastifyReply, result: CartResult) => {
    if (result.guestCookie === "clear") clearGuestCartCookie(reply);
    else if (result.guestCookie !== null) {
      setGuestCartCookie(reply, result.guestCookie.set, GUEST_CART_TTL_MS);
    }
    return result.cart;
  };

  app.get(
    "/",
    { schema: { tags, response: { 200: cartResponseSchema } } },
    async (request, reply) => send(reply, await cart.get(await owner(request))),
  );

  app.post(
    "/items",
    {
      config: writeLimit,
      schema: { tags, body: addCartItemRequestSchema, response: { 200: cartResponseSchema } },
    },
    async (request, reply) =>
      send(
        reply,
        await cart.add(await owner(request), request.body.variantId, request.body.quantity),
      ),
  );

  app.put(
    "/items/:variantId",
    {
      config: writeLimit,
      schema: {
        tags,
        params: variantParamsSchema,
        body: setCartItemRequestSchema,
        response: { 200: cartResponseSchema },
      },
    },
    async (request, reply) =>
      send(
        reply,
        await cart.set(await owner(request), request.params.variantId, request.body.quantity),
      ),
  );

  app.delete(
    "/items/:variantId",
    {
      config: writeLimit,
      schema: { tags, params: variantParamsSchema, response: { 200: cartResponseSchema } },
    },
    async (request, reply) =>
      send(reply, await cart.remove(await owner(request), request.params.variantId)),
  );
  done();
};
