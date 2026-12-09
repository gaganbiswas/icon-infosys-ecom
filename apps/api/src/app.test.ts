import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { capturingLogger, fakeClients, testApp, testConfig } from "../test/helpers.ts";
import { AppError } from "./lib/errors.ts";
import type { ErrorBody } from "./lib/errors.ts";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(options: Parameters<typeof testApp>[0] = {}) {
  const built = await testApp(options);
  app = built.app;
  return built;
}

describe("GET /healthz", () => {
  it("returns ok without touching dependencies", async () => {
    const { app } = await start({
      clients: fakeClients({ db: () => Promise.reject(new Error("down")) }),
    });
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("GET /readyz", () => {
  it("is 200 when Postgres and Redis respond", async () => {
    const { app } = await start();
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", checks: { database: "ok", redis: "ok" } });
  });

  it("is 503 when Postgres is down, without leaking the error", async () => {
    const { app } = await start({
      clients: fakeClients({
        db: () => Promise.reject(new Error("password authentication failed for user icon_app")),
      }),
    });
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      status: "unavailable",
      checks: { database: "fail", redis: "ok" },
    });
    expect(res.body).not.toContain("password");
  });

  it("is 503 when Redis is down", async () => {
    const { app } = await start({
      clients: fakeClients({ cache: () => Promise.reject(new Error("ECONNREFUSED")) }),
    });
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      status: "unavailable",
      checks: { database: "ok", redis: "fail" },
    });
  });
});

describe("security headers", () => {
  it("sets the §7 headers and hides the framework", async () => {
    const { app } = await start();
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.headers["content-security-policy"]).toBe(
      "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'",
    );
    expect(res.headers["strict-transport-security"]).toBe(
      "max-age=63072000; includeSubDomains; preload",
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(res.headers["permissions-policy"]).toContain("camera=()");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS", () => {
  it("allows a listed origin with credentials", async () => {
    const { app } = await start();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/healthz",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "POST" },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("does not allow an unlisted origin", async () => {
    const { app } = await start();
    const res = await app.inject({
      method: "GET",
      url: "/healthz",
      headers: { origin: "https://evil.example" },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("request IDs", () => {
  it("echoes a well-formed upstream ID", async () => {
    const { app } = await start();
    const id = "0f3c9a5e2b7d4c18a6e1f0b9d2c4e7a1";
    const res = await app.inject({
      method: "GET",
      url: "/healthz",
      headers: { "x-request-id": id },
    });
    expect(res.headers["x-request-id"]).toBe(id);
  });

  it("replaces a malformed one", async () => {
    const { app } = await start();
    const res = await app.inject({
      method: "GET",
      url: "/healthz",
      headers: { "x-request-id": "<bad>" },
    });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("error handling", () => {
  async function appWithRoutes(logger?: ReturnType<typeof capturingLogger>["logger"]) {
    const { app } = await start(logger ? { logger } : {});
    app.get("/boom", () => {
      throw new Error("db password is hunter2");
    });
    app.get("/conflict", () => {
      throw new AppError(409, "STALE_VERSION", "This product was changed by someone else.", [
        { path: "/version", message: "is stale" },
      ]);
    });
    // These test body handling, so they skip the CSRF check (covered below).
    const noCsrf = { config: { csrf: false } } as const;
    app.post(
      "/typed",
      { ...noCsrf, schema: { body: z.strictObject({ qty: z.int().min(1) }) } },
      () => ({ ok: true }),
    );
    app.post("/echo", noCsrf, (request) => request.body);
    app.post("/guarded", () => ({ ok: true }));
    return app;
  }

  it("returns the standard 404 shape with the request ID", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Not found.", requestId: res.headers["x-request-id"] },
    });
  });

  it("hides unexpected errors from the client but logs them", async () => {
    const { logger, lines } = capturingLogger(testConfig());
    const app = await appWithRoutes(logger);
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
        requestId: res.headers["x-request-id"],
      },
    });
    expect(res.body).not.toContain("hunter2");
    expect(res.body).not.toContain("stack");
    expect(lines().some((l) => l.includes('"level":50') && l.includes("unhandled error"))).toBe(
      true,
    );
  });

  it("passes AppError code, message and details through", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({ method: "GET", url: "/conflict" });
    expect(res.statusCode).toBe(409);
    expect(res.json<ErrorBody>().error).toMatchObject({
      code: "STALE_VERSION",
      message: "This product was changed by someone else.",
      details: [{ path: "/version", message: "is stale" }],
    });
  });

  it("returns VALIDATION_ERROR with details for schema failures", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/typed", payload: { qty: 0 } });
    expect(res.statusCode).toBe(400);
    expect(res.json<ErrorBody>().error.code).toBe("VALIDATION_ERROR");
    expect(res.json<ErrorBody>().error.details?.[0]?.path).toBe("/qty");
  });

  it("rejects malformed JSON with a generic 400", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { "content-type": "application/json" },
      payload: '{"a":',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<ErrorBody>().error.code).toBe("BAD_REQUEST");
  });

  it("rejects bodies over the limit with 413", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      payload: { a: "x".repeat(200 * 1024) },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json<ErrorBody>().error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rejects state-changing requests without a CSRF token with 403", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/guarded", payload: {} });
    expect(res.statusCode).toBe(403);
    expect(res.json<ErrorBody>().error.code).toBe("CSRF_TOKEN_INVALID");
  });

  it("rejects unknown fields", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({ method: "POST", url: "/typed", payload: { qty: 1, x: 1 } });
    expect(res.statusCode).toBe(400);
    expect(res.json<ErrorBody>().error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects unsupported content types with 415", async () => {
    const app = await appWithRoutes();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { "content-type": "application/xml" },
      payload: "<a/>",
    });
    expect(res.statusCode).toBe(415);
    expect(res.json<ErrorBody>().error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });
});

describe("OpenAPI docs", () => {
  it("documents the auth routes outside production", async () => {
    const { app } = await start();
    const res = await app.inject({ method: "GET", url: "/v1/docs/openapi.json" });
    expect(res.statusCode).toBe(200);
    const doc = res.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(doc.openapi).toMatch(/^3\./);
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(["/v1/auth/register", "/v1/auth/login", "/v1/auth/session"]),
    );
    expect(Object.keys(doc.paths)).not.toContain("/v1/docs/openapi.json");
  });

  it("is not served when disabled", async () => {
    const { app } = await start({ config: { ...testConfig(), docsEnabled: false } });
    const res = await app.inject({ method: "GET", url: "/v1/docs/openapi.json" });
    expect(res.statusCode).toBe(404);
  });
});

describe("request logging", () => {
  it("never logs query strings or auth headers", async () => {
    const { logger, lines } = capturingLogger(testConfig());
    const { app } = await start({ logger });
    await app.inject({
      method: "GET",
      url: "/healthz?token=verify-abc123",
      headers: { authorization: "Bearer sk_live_999", cookie: "__Host-sid=sess_777" },
    });
    const log = lines().join("\n");
    expect(log).toContain("/healthz?[REDACTED]");
    for (const secret of ["verify-abc123", "sk_live_999", "sess_777"])
      expect(log).not.toContain(secret);
  });
});

describe("shutdown", () => {
  it("closes the database and Redis connections", async () => {
    const clients = fakeClients();
    const { app } = await testApp({ clients });
    await app.close();
    expect(clients.calls).toEqual({ dbDisconnect: 1, cacheQuit: 1 });
  });
});
