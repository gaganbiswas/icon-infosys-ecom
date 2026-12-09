/**
 * /v1/auth: customer authentication endpoints (§5.1). Routes validate input with the shared Zod
 * schemas and shape output; the service holds the logic (§3).
 *
 * Every state-changing route needs the X-CSRF-Token header (plugins/csrf.ts). Fetch a token from
 * GET /v1/auth/csrf first, and again after signing in or out.
 */
import {
  csrfResponseSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  messageResponseSchema,
  registerRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  sessionResponseSchema,
  verifyEmailRequestSchema,
} from "@icon/shared/auth";
import type { FastifyPluginCallback, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { AppError, serviceUnavailable } from "../../lib/errors.ts";
import type { Cache } from "../../plugins/clients.ts";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "../../plugins/cookies.ts";
import { issueCsrfToken } from "../../plugins/csrf.ts";
import type { AuthenticatedSession, AuthService } from "./service.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by `requireSession` on routes that need a signed-in customer. */
    auth: (AuthenticatedSession & { token: string }) | null;
  }
}

export interface AuthRoutesOptions {
  service: AuthService;
  cache: Cache;
}

const TEN_MINUTES = 10 * 60_000;

/** Per-IP limits on top of the global one; auth fails closed if Redis is down (§15.4). */
const limit = (max: number, timeWindow = TEN_MINUTES) =>
  ({ rateLimit: { max, timeWindow, skipOnError: false } }) as const;

export const MESSAGES = {
  registered:
    "Thanks. If those details can be used, we have emailed you a link to confirm your address.",
  verified: "Your email address is confirmed.",
  resent: "If that address needs confirming, we have emailed you a new link.",
  resetRequested:
    "If an account uses that address, we have emailed you a link to reset your password.",
  passwordReset: "Your password has been changed. Please sign in again.",
} as const;

export function unauthenticated(): AppError {
  return new AppError(401, "UNAUTHENTICATED", "Please sign in to continue.");
}

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (instance, options, done) => {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { service, cache } = options;

  // Sessions and attempt counters live in Redis: without it, refuse rather than guess (§15.4).
  const requireRedis = () =>
    cache.status === "ready" ? Promise.resolve() : Promise.reject(serviceUnavailable());

  const requireSession: preHandlerAsyncHookHandler = async (request: FastifyRequest) => {
    const token = readSessionToken(request);
    const session = token ? await service.authenticate(token) : null;
    if (!token || !session) throw unauthenticated();
    request.auth = { ...session, token };
  };

  app.decorateRequest("auth", null);
  app.addHook("onSend", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get(
    "/csrf",
    { schema: { tags: ["auth"], response: { 200: csrfResponseSchema } } },
    async (request, reply) => ({ token: issueCsrfToken(request, reply) }),
  );

  app.post(
    "/register",
    {
      onRequest: requireRedis,
      config: limit(10),
      schema: {
        tags: ["auth"],
        body: registerRequestSchema,
        response: { 202: messageResponseSchema },
      },
    },
    async (request, reply) => {
      await service.register(request.body);
      return reply.code(202).send({ message: MESSAGES.registered });
    },
  );

  app.post(
    "/verify-email",
    {
      onRequest: requireRedis,
      config: limit(20),
      schema: {
        tags: ["auth"],
        body: verifyEmailRequestSchema,
        response: { 200: messageResponseSchema },
      },
    },
    async (request) => {
      await service.verifyEmail(request.body.token);
      return { message: MESSAGES.verified };
    },
  );

  app.post(
    "/verify-email/resend",
    {
      onRequest: requireRedis,
      config: limit(10),
      schema: {
        tags: ["auth"],
        body: resendVerificationRequestSchema,
        response: { 202: messageResponseSchema },
      },
    },
    async (request, reply) => {
      await service.resendVerification(request.body.email);
      return reply.code(202).send({ message: MESSAGES.resent });
    },
  );

  app.post(
    "/login",
    {
      onRequest: requireRedis,
      config: limit(30),
      schema: {
        tags: ["auth"],
        body: loginRequestSchema,
        response: { 200: sessionResponseSchema },
      },
    },
    async (request, reply) => {
      const { user, token, record } = await service.login(request.body, readSessionToken(request));
      setSessionCookie(reply, token, record);
      return { user };
    },
  );

  app.post(
    "/logout",
    { onRequest: requireRedis, config: limit(60), schema: { tags: ["auth"] } },
    async (request, reply) => {
      await service.logout(readSessionToken(request));
      clearSessionCookie(reply);
      return reply.code(204).send();
    },
  );

  app.post(
    "/logout-all",
    {
      onRequest: requireRedis,
      preHandler: requireSession,
      config: limit(60),
      schema: { tags: ["auth"], security: [{ session: [], csrf: [] }] },
    },
    async (request, reply) => {
      if (!request.auth) throw unauthenticated();
      await service.logoutAll(request.auth.user.id);
      clearSessionCookie(reply);
      return reply.code(204).send();
    },
  );

  app.get(
    "/session",
    {
      onRequest: requireRedis,
      preHandler: requireSession,
      schema: {
        tags: ["auth"],
        security: [{ session: [] }],
        response: { 200: sessionResponseSchema },
      },
    },
    (request) =>
      request.auth
        ? Promise.resolve({ user: request.auth.user })
        : Promise.reject(unauthenticated()),
  );

  app.post(
    "/password/forgot",
    {
      onRequest: requireRedis,
      config: limit(10),
      schema: {
        tags: ["auth"],
        body: forgotPasswordRequestSchema,
        response: { 202: messageResponseSchema },
      },
    },
    async (request, reply) => {
      await service.forgotPassword(request.body.email);
      return reply.code(202).send({ message: MESSAGES.resetRequested });
    },
  );

  app.post(
    "/password/reset",
    {
      onRequest: requireRedis,
      config: limit(20),
      schema: {
        tags: ["auth"],
        body: resetPasswordRequestSchema,
        response: { 200: messageResponseSchema },
      },
    },
    async (request, reply) => {
      await service.resetPassword(request.body.token, request.body.password);
      clearSessionCookie(reply);
      return { message: MESSAGES.passwordReset };
    },
  );

  done();
};
