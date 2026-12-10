/**
 * Builds the Fastify app from injected dependencies. No I/O happens here, so tests construct it
 * with their own clients and `app.inject()` (CLAUDE.md §8).
 */
import Fastify, { LogController } from "fastify";
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { Config } from "./config.ts";
import type { BreachedPasswordChecker } from "./lib/breached-passwords.ts";
import { redisJsonCache } from "./lib/cache.ts";
import { serviceUnavailable } from "./lib/errors.ts";
import type { ObjectStorage } from "./lib/storage.ts";
import { requestIdFrom } from "./logger.ts";
import { createAuthRepo } from "./modules/auth/repo.ts";
import { authRoutes } from "./modules/auth/routes.ts";
import { createAuthService } from "./modules/auth/service.ts";
import type { AuthServiceDeps } from "./modules/auth/service.ts";
import { SessionStore } from "./modules/auth/sessions.ts";
import { LoginThrottle, SendLimiter } from "./modules/auth/throttle.ts";
import { createCartRepo } from "./modules/cart/repo.ts";
import { cartRoutes } from "./modules/cart/routes.ts";
import { createCartService } from "./modules/cart/service.ts";
import { createCatalogRepo } from "./modules/catalog/repo.ts";
import { catalogRoutes } from "./modules/catalog/routes.ts";
import { createCatalogService } from "./modules/catalog/service.ts";
import { createContentRepo } from "./modules/content/repo.ts";
import { contentRoutes } from "./modules/content/routes.ts";
import { createContentService } from "./modules/content/service.ts";
import { healthRoutes } from "./modules/health/routes.ts";
import type { EmailQueue } from "./modules/notifications/queue.ts";
import { postgresSearchEngine } from "./modules/search/postgres-engine.ts";
import { searchRoutes } from "./modules/search/routes.ts";
import { createSearchService } from "./modules/search/service.ts";
import { createReviewRepo } from "./modules/reviews/repo.ts";
import { createReviewService } from "./modules/reviews/service.ts";
import { createWishlistRepo } from "./modules/wishlist/repo.ts";
import { wishlistRoutes } from "./modules/wishlist/routes.ts";
import { createWishlistService } from "./modules/wishlist/service.ts";
import { closeCache } from "./plugins/clients.ts";
import type { Cache, Database } from "./plugins/clients.ts";
import { readSessionToken, registerCookies } from "./plugins/cookies.ts";
import { registerCsrf } from "./plugins/csrf.ts";
import { registerDocs } from "./plugins/docs.ts";
import { registerErrorHandling } from "./plugins/error-handler.ts";
import { registerMedia } from "./plugins/media.ts";
import { registerRateLimit } from "./plugins/rate-limit.ts";
import { registerSecurity } from "./plugins/security.ts";

export interface AppDependencies {
  config: Config;
  db: Database;
  cache: Cache;
  /** A pino logger built from `loggerOptions()`; tests pass a silent or capturing one. */
  logger: FastifyBaseLogger;
  emails: EmailQueue;
  breachChecker: BreachedPasswordChecker;
  /** Media storage (local disk or S3), from createStorage(config.storage). */
  storage: ObjectStorage;
  /** Tests only: deterministic time, no real delays, awaitable background work. */
  authOverrides?: Partial<
    Pick<AuthServiceDeps, "now" | "sleep" | "defer" | "sessions" | "throttle">
  >;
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
  emails,
  breachChecker,
  storage,
  authOverrides = {},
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
    await Promise.allSettled([db.$disconnect(), closeCache(cache), emails.close()]);
  });

  // Every route validates and serialises with Zod schemas, shared with the front-ends (§7, §14).
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandling(app);
  await registerSecurity(app, config);
  await registerCookies(app, config.secrets.session);
  await registerCsrf(app, config.secrets.csrf);
  await registerRateLimit(app, cache, config.secrets.internalApi);
  await registerDocs(app, config.docsEnabled);

  await app.register(healthRoutes, {
    checks: [
      { name: "database", run: () => db.$queryRaw`SELECT 1` },
      { name: "redis", run: () => cache.ping() },
    ],
  });

  const auth = createAuthService({
    repo: createAuthRepo(db),
    sessions: new SessionStore(cache),
    throttle: new LoginThrottle(cache),
    sendLimiter: new SendLimiter(cache),
    emails,
    breachChecker,
    storefrontUrl: config.urls.storefront,
    logger: app.log,
    ...authOverrides,
  });
  await app.register(authRoutes, { prefix: "/v1/auth", service: auth, cache });

  const catalog = createCatalogService({
    repo: createCatalogRepo(db),
    cache: redisJsonCache(cache, "catalog", app.log),
    media: storage,
  });
  const search = createSearchService({
    engine: postgresSearchEngine(db),
    catalog,
    cache: redisJsonCache(cache, "catalog", app.log),
    currency: config.defaultCurrency,
  });
  const reviews = createReviewService({ repo: createReviewRepo(db), catalog });
  await app.register(catalogRoutes, { prefix: "/v1/catalog", catalog, search, reviews });
  await app.register(searchRoutes, { prefix: "/v1/search", search });

  const content = createContentService({
    repo: createContentRepo(db),
    catalog,
    cache: redisJsonCache(cache, "content", app.log),
    media: storage,
    allowedLinkHosts: [new URL(config.urls.storefront).hostname],
  });
  await app.register(contentRoutes, { prefix: "/v1/content", content });

  /**
   * The signed-in customer, if any. Guests need no Redis; a session cookie cannot be checked
   * without it, so that fails closed (§15.4) rather than treating the customer as a guest.
   */
  const currentUserId = async (request: FastifyRequest): Promise<string | null> => {
    const sid = readSessionToken(request);
    if (sid === undefined) return null;
    if (cache.status !== "ready") throw serviceUnavailable();
    return (await auth.authenticate(sid))?.user.id ?? null;
  };
  const commerce = { catalog, media: storage, currency: config.defaultCurrency };
  const cart = createCartService({ repo: createCartRepo(db), ...commerce });
  await app.register(cartRoutes, { prefix: "/v1/cart", cart, currentUserId });
  const wishlist = createWishlistService({ repo: createWishlistRepo(db), ...commerce });
  await app.register(wishlistRoutes, { prefix: "/v1/wishlist", wishlist, currentUserId });
  if (config.storage.driver === "local") await registerMedia(app, config.storage.dir);

  return app;
}
