/**
 * Integration: customer auth routes (CLAUDE.md §5.1, §7, §15) against the real *_test database
 * and the test Redis database.
 */
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ErrorBody } from "../src/lib/errors.ts";
import { MESSAGES } from "../src/modules/auth/routes.ts";
import { LOGIN_POLICY } from "../src/modules/auth/throttle.ts";
import { BREACHED_PASSWORD, Browser, startAuthApp, tokenFrom } from "./auth-harness.ts";
import type { AuthHarness } from "./auth-harness.ts";
import { connectTestDatabases, resetDatabase } from "./db.ts";
import type { TestDatabases } from "./db.ts";
import { integrationEnv } from "./integration-env.ts";

const env = integrationEnv();
let dbs: TestDatabases;
let h: AuthHarness;

beforeAll(async () => {
  dbs = connectTestDatabases(env);
  h = await startAuthApp(env);
});

afterAll(async () => {
  await h.app.close();
  await dbs.disconnect();
});

beforeEach(async () => {
  await resetDatabase(dbs.migrator);
  await h.cache.flushdb();
  h.emails.sent.length = 0;
  h.delays.length = 0;
  h.clock.offsetMs = 0;
});

const PASSWORD = "correct horse battery";
const account = {
  fullName: "Anne-Marie O'Brien",
  email: "anne@example.com",
  phone: "07911 123456",
  password: PASSWORD,
};

const errorCode = (res: LightMyRequestResponse) => res.json<ErrorBody>().error.code;

async function register(browser: Browser, overrides: Partial<typeof account> = {}) {
  return browser.post("/v1/auth/register", { payload: { ...account, ...overrides } });
}

async function login(browser: Browser, overrides: Record<string, unknown> = {}) {
  return browser.post("/v1/auth/login", {
    payload: { email: account.email, password: PASSWORD, ...overrides },
  });
}

/** Registers and verifies `account`, then signs in; returns the signed-in browser. */
async function signedIn(ip?: string): Promise<Browser> {
  const browser = new Browser(h.app, ip);
  if ((await dbs.app.user.count({ where: { email: account.email } })) === 0) {
    expect((await register(browser)).statusCode).toBe(202);
    const token = tokenFrom(h, "verify-email");
    expect((await browser.post("/v1/auth/verify-email", { payload: { token } })).statusCode).toBe(
      200,
    );
  }
  expect((await login(browser)).statusCode).toBe(200);
  return browser;
}

describe("CSRF (§7)", () => {
  it("rejects state-changing requests without a token", async () => {
    const res = await new Browser(h.app).post("/v1/auth/login", {
      csrf: false,
      payload: { email: account.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe("CSRF_TOKEN_INVALID");
  });

  it("rejects a forged token and a token in the body", async () => {
    const browser = new Browser(h.app);
    const token = await browser.csrfToken();
    const forged = await browser.post("/v1/auth/logout", {
      csrf: false,
      headers: { "x-csrf-token": `${token}x` },
    });
    expect(forged.statusCode).toBe(403);
    const inBody = await browser.post("/v1/auth/password/forgot", {
      csrf: false,
      payload: { email: account.email, _csrf: token },
    });
    expect(inBody.statusCode).toBe(403);
  });

  it("rejects a token without its secret cookie", async () => {
    const token = await new Browser(h.app).csrfToken();
    const res = await new Browser(h.app).post("/v1/auth/logout", {
      csrf: false,
      headers: { "x-csrf-token": token },
    });
    expect(res.statusCode).toBe(403);
  });

  it("binds tokens to the session: a token from before sign-in stops working", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    const before = await browser.csrfToken();
    expect((await login(browser)).statusCode).toBe(200);
    const res = await browser.post("/v1/auth/logout", {
      csrf: false,
      headers: { "x-csrf-token": before },
    });
    expect(res.statusCode).toBe(403);
  });

  it("sets the CSRF secret in a __Host- HttpOnly cookie", async () => {
    const browser = new Browser(h.app);
    const res = await browser.get("/v1/auth/csrf");
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toMatch(/^__Host-csrf=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("POST /v1/auth/register", () => {
  it("creates the account in stored forms and emails a verification link", async () => {
    const res = await register(new Browser(h.app), { email: "  Anne@Example.COM " });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ message: MESSAGES.registered });
    expect(res.headers["set-cookie"]).toBeUndefined();

    const user = await dbs.app.user.findUniqueOrThrow({ where: { email: "anne@example.com" } });
    expect(user).toMatchObject({
      fullName: "Anne-Marie O'Brien",
      phone: "+447911123456",
      status: "ACTIVE",
      emailVerifiedAt: null,
    });
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);

    expect(h.emails.sent).toHaveLength(1);
    const [email] = h.emails.sent;
    expect(email).toMatchObject({
      kind: "verify-email",
      to: "anne@example.com",
      name: user.fullName,
    });
    // The token is in the fragment, so it never reaches server logs or Referer headers.
    expect(email && "link" in email ? email.link : "").toMatch(
      /^http:\/\/localhost:3000\/verify-email#token=[A-Za-z0-9_-]{43}$/,
    );
    const stored = await dbs.app.emailVerification.findFirstOrThrow({ where: { userId: user.id } });
    expect(Buffer.from(stored.tokenHash).toString("base64url")).not.toBe(
      tokenFrom(h, "verify-email"),
    );
  });

  it("answers duplicates exactly like new registrations and sends nothing", async () => {
    const browser = new Browser(h.app);
    const first = await register(browser);
    h.emails.sent.length = 0;
    const sameEmail = await register(browser, { phone: "+44 7400 123456" });
    const samePhone = await register(browser, { email: "other@example.com" });
    for (const res of [sameEmail, samePhone]) {
      expect(res.statusCode).toBe(first.statusCode);
      expect(res.body).toBe(first.body);
    }
    expect(h.emails.sent).toHaveLength(0);
    expect(await dbs.app.user.count()).toBe(1);
  });

  it("creates one account when the same email registers in parallel (§15.2)", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        register(new Browser(h.app, `10.0.0.${String(i + 1)}`), {
          phone: `+44 7911 1234${String(i).padStart(2, "0")}`,
        }),
      ),
    );
    expect(results.map((res) => res.statusCode)).toEqual(Array(8).fill(202));
    expect(await dbs.app.user.count()).toBe(1);
    expect(h.emails.sent).toHaveLength(1);
  });

  it("rejects invalid input with field details and creates nothing", async () => {
    const browser = new Browser(h.app);
    for (const payload of [
      { ...account, phone: "12345" },
      { ...account, password: "short" },
      { ...account, email: "not-an-email" },
      { ...account, fullName: "   " },
      { ...account, role: "SUPER_ADMIN" },
      { email: account.email, password: PASSWORD },
    ]) {
      const res = await browser.post("/v1/auth/register", { payload });
      expect(res.statusCode).toBe(400);
      expect(errorCode(res)).toBe("VALIDATION_ERROR");
      expect(res.json<ErrorBody>().error.details?.length).toBeGreaterThan(0);
    }
    expect(await dbs.app.user.count()).toBe(0);
  });

  it("refuses breached passwords", async () => {
    const res = await register(new Browser(h.app), { password: BREACHED_PASSWORD });
    expect(res.statusCode).toBe(400);
    expect(res.json<ErrorBody>().error.details).toEqual([
      expect.objectContaining({ path: "/password" }),
    ]);
    expect(await dbs.app.user.count()).toBe(0);
  });

  it("still succeeds when the email cannot be queued (§15.4)", async () => {
    const failing = await startAuthApp(env, {
      emails: {
        enqueue: () => Promise.reject(new Error("redis down")),
        close: () => Promise.resolve(),
      },
    });
    try {
      const res = await register(new Browser(failing.app));
      expect(res.statusCode).toBe(202);
      expect(await dbs.app.user.count()).toBe(1);
    } finally {
      await failing.app.close();
    }
  });
});

describe("POST /v1/auth/verify-email", () => {
  async function registered() {
    const browser = new Browser(h.app);
    await register(browser);
    return { browser, token: tokenFrom(h, "verify-email") };
  }

  it("verifies once; the link cannot be reused", async () => {
    const { browser, token } = await registered();
    const res = await browser.post("/v1/auth/verify-email", { payload: { token } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: MESSAGES.verified });
    const user = await dbs.app.user.findUniqueOrThrow({ where: { email: account.email } });
    expect(user.emailVerifiedAt).not.toBeNull();

    const again = await browser.post("/v1/auth/verify-email", { payload: { token } });
    expect(again.statusCode).toBe(400);
    expect(errorCode(again)).toBe("INVALID_OR_EXPIRED_TOKEN");
  });

  it("rejects links older than 24 hours", async () => {
    const { browser, token } = await registered();
    h.clock.advance(24 * 60 * 60_000 + 1);
    const res = await browser.post("/v1/auth/verify-email", { payload: { token } });
    expect(errorCode(res)).toBe("INVALID_OR_EXPIRED_TOKEN");
  });

  it("accepts exactly one of many parallel uses of a link", async () => {
    const { token } = await registered();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        new Browser(h.app).post("/v1/auth/verify-email", { payload: { token } }),
      ),
    );
    expect(results.filter((res) => res.statusCode === 200)).toHaveLength(1);
    expect(results.filter((res) => res.statusCode === 400)).toHaveLength(9);
  });

  it("rejects unknown and malformed tokens", async () => {
    const browser = new Browser(h.app);
    const unknown = await browser.post("/v1/auth/verify-email", {
      payload: { token: "A".repeat(43) },
    });
    expect(errorCode(unknown)).toBe("INVALID_OR_EXPIRED_TOKEN");
    const malformed = await browser.post("/v1/auth/verify-email", { payload: { token: "x" } });
    expect(errorCode(malformed)).toBe("VALIDATION_ERROR");
  });
});

describe("POST /v1/auth/verify-email/resend", () => {
  const resend = (email: string) =>
    new Browser(h.app).post("/v1/auth/verify-email/resend", { payload: { email } });

  it("sends a new link only to unverified accounts, with the same response for all", async () => {
    await register(new Browser(h.app));
    h.emails.sent.length = 0;
    const known = await resend(account.email);
    const unknown = await resend("nobody@example.com");
    await h.settle();
    expect(known.statusCode).toBe(202);
    expect(unknown.body).toBe(known.body);
    expect(h.emails.sent).toEqual([
      expect.objectContaining({ kind: "verify-email", to: account.email }),
    ]);

    // The new link works.
    const res = await new Browser(h.app).post("/v1/auth/verify-email", {
      payload: { token: tokenFrom(h, "verify-email") },
    });
    expect(res.statusCode).toBe(200);
    h.emails.sent.length = 0;
    await resend(account.email);
    await h.settle();
    expect(h.emails.sent).toHaveLength(0);
  });

  it("sends at most 3 per address per hour", async () => {
    await register(new Browser(h.app));
    h.emails.sent.length = 0;
    for (let i = 0; i < 5; i++) expect((await resend(account.email)).statusCode).toBe(202);
    await h.settle();
    expect(h.emails.sent).toHaveLength(3);
  });
});

describe("POST /v1/auth/login", () => {
  it("signs in with a __Host- session cookie and no persistent lifetime", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    const res = await login(browser, { email: "ANNE@example.com " });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      user: {
        id: expect.any(String) as string,
        fullName: account.fullName,
        email: account.email,
        emailVerified: false,
      },
    });
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toMatch(/^__Host-sid=/);
    expect(setCookie).toMatch(/; Path=\//);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).not.toMatch(/Max-Age|Expires|Domain/);
    expect(res.headers["cache-control"]).toBe("no-store");

    const session = await browser.get("/v1/auth/session");
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual(res.json());
  });

  it("keeps remembered sessions for 30 days", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    const res = await login(browser, { rememberMe: true });
    expect(String(res.headers["set-cookie"])).toMatch(/Max-Age=2592000/);
  });

  it("fails identically for a wrong password, an unknown email and a disabled account", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    await register(browser, { email: "disabled@example.com", phone: "+44 7400 123456" });
    await dbs.app.user.update({
      where: { email: "disabled@example.com" },
      data: { status: "DISABLED" },
    });

    const responses = [
      await login(browser, { password: "wrong password!" }),
      await login(browser, { email: "nobody@example.com" }),
      await login(browser, { email: "disabled@example.com" }),
    ];
    for (const res of responses) {
      expect(res.statusCode).toBe(401);
      expect(res.json<ErrorBody>().error).toMatchObject({
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password.",
      });
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("rotates the session ID on sign-in (§5.1)", async () => {
    const browser = await signedIn();
    const oldCookie = browser.cookies.get("__Host-sid");
    expect((await login(browser)).statusCode).toBe(200);
    expect(browser.cookies.get("__Host-sid")).not.toBe(oldCookie);

    const stale = new Browser(h.app);
    stale.cookies.set("__Host-sid", oldCookie ?? "");
    expect((await stale.get("/v1/auth/session")).statusCode).toBe(401);
  });

  it("slows down repeated failures, then locks the account and emails its owner once", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    h.emails.sent.length = 0;
    for (let i = 0; i < LOGIN_POLICY.maxFailures; i++) {
      expect((await login(browser, { password: "wrong password!" })).statusCode).toBe(401);
    }
    expect(h.delays).toEqual([0, 0, 0, 250, 500, 1000, 2000, 4000, 4000, 4000]);

    const locked = await login(browser);
    expect(locked.statusCode).toBe(429);
    expect(errorCode(locked)).toBe("TOO_MANY_ATTEMPTS");
    expect(Number(locked.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(locked.headers["retry-after"])).toBeLessThanOrEqual(15 * 60);

    expect(h.emails.sent).toEqual([
      expect.objectContaining({ kind: "account-locked", to: account.email, unlockMinutes: 15 }),
    ]);
  });

  it("locks unknown emails too, so lockouts reveal nothing", async () => {
    const browser = new Browser(h.app);
    for (let i = 0; i < LOGIN_POLICY.maxFailures; i++) {
      await login(browser, { email: "nobody@example.com" });
    }
    const res = await login(browser, { email: "nobody@example.com" });
    expect(res.statusCode).toBe(429);
    expect(h.emails.sent).toHaveLength(0);
  });

  it("forgets earlier failures after a successful sign-in", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    for (let i = 0; i < 5; i++) await login(browser, { password: "wrong password!" });
    expect((await login(browser)).statusCode).toBe(200);
    h.delays.length = 0;
    await login(browser, { password: "wrong password!" });
    expect(h.delays).toEqual([0]);
  });

  it("rate-limits sign-in attempts per IP address", async () => {
    const browser = new Browser(h.app, "10.9.9.9");
    let res = await login(browser, { email: "a@example.com" });
    for (let i = 1; i <= 30 && res.statusCode !== 429; i++) {
      res = await login(browser, { email: `user${String(i)}@example.com` });
    }
    expect(res.statusCode).toBe(429);
    expect(errorCode(res)).toBe("RATE_LIMITED");
    expect(res.headers["retry-after"]).toBeDefined();
    // Other addresses are unaffected.
    expect((await login(new Browser(h.app, "10.9.9.10"))).statusCode).toBe(401);
  });
});

describe("sessions", () => {
  it("GET /session is 401 without a cookie or with a tampered one", async () => {
    const anonymous = await new Browser(h.app).get("/v1/auth/session");
    expect(anonymous.statusCode).toBe(401);
    expect(errorCode(anonymous)).toBe("UNAUTHENTICATED");

    const browser = await signedIn();
    const cookie = browser.cookies.get("__Host-sid") ?? "";
    browser.cookies.set("__Host-sid", `x${cookie.slice(1)}`);
    expect((await browser.get("/v1/auth/session")).statusCode).toBe(401);
  });

  it("ends sessions at the absolute timeout even when active", async () => {
    const browser = await signedIn();
    h.clock.advance(12 * 60 * 60_000);
    expect((await browser.get("/v1/auth/session")).statusCode).toBe(401);
  });

  it("revokes sessions of a disabled account immediately (§15.3)", async () => {
    const browser = await signedIn();
    await dbs.app.user.update({ where: { email: account.email }, data: { status: "DISABLED" } });
    expect((await browser.get("/v1/auth/session")).statusCode).toBe(401);
    await dbs.app.user.update({ where: { email: account.email }, data: { status: "ACTIVE" } });
    expect((await browser.get("/v1/auth/session")).statusCode).toBe(401);
  });

  it("logout ends the session and clears the cookie", async () => {
    const browser = await signedIn();
    const cookie = browser.cookies.get("__Host-sid") ?? "";
    const res = await browser.post("/v1/auth/logout");
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toMatch(/^__Host-sid=;/);
    const replay = new Browser(h.app);
    replay.cookies.set("__Host-sid", cookie);
    expect((await replay.get("/v1/auth/session")).statusCode).toBe(401);
    // Logging out without a session is harmless.
    expect((await new Browser(h.app).post("/v1/auth/logout")).statusCode).toBe(204);
  });

  it("logout-all ends every session of the account and needs one", async () => {
    const phone = await signedIn("10.0.0.1");
    const laptop = await signedIn("10.0.0.2");
    expect((await phone.post("/v1/auth/logout-all")).statusCode).toBe(204);
    expect((await phone.get("/v1/auth/session")).statusCode).toBe(401);
    expect((await laptop.get("/v1/auth/session")).statusCode).toBe(401);
    expect((await new Browser(h.app).post("/v1/auth/logout-all")).statusCode).toBe(401);
  });
});

describe("password reset", () => {
  const forgot = (email: string) =>
    new Browser(h.app).post("/v1/auth/password/forgot", { payload: { email } });
  const reset = (token: string, password: string) =>
    new Browser(h.app).post("/v1/auth/password/reset", { payload: { token, password } });

  it("emails a link only for existing accounts, with the same response for all", async () => {
    await register(new Browser(h.app));
    h.emails.sent.length = 0;
    const known = await forgot(account.email);
    const unknown = await forgot("nobody@example.com");
    await h.settle();
    expect(known.statusCode).toBe(202);
    expect(known.json()).toEqual({ message: MESSAGES.resetRequested });
    expect(unknown.body).toBe(known.body);
    expect(h.emails.sent).toHaveLength(1);
    expect(h.emails.sent[0]).toMatchObject({ kind: "password-reset", to: account.email });
  });

  it("changes the password once, signs out everywhere and kills older links", async () => {
    const browser = await signedIn();
    await forgot(account.email);
    await forgot(account.email);
    await h.settle();
    const [older, newer] = h.emails.sent
      .filter((email) => email.kind === "password-reset")
      .map((email) => ("link" in email ? new URL(email.link).hash.slice(7) : ""));

    const res = await reset(newer ?? "", "a brand new passphrase");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ message: MESSAGES.passwordReset });

    expect((await browser.get("/v1/auth/session")).statusCode).toBe(401);
    expect((await reset(newer ?? "", "another new passphrase")).statusCode).toBe(400);
    expect((await reset(older ?? "", "another new passphrase")).statusCode).toBe(400);
    expect((await login(new Browser(h.app))).statusCode).toBe(401);
    expect(
      (await login(new Browser(h.app), { password: "a brand new passphrase" })).statusCode,
    ).toBe(200);
  });

  it("rejects links older than 30 minutes", async () => {
    await register(new Browser(h.app));
    await forgot(account.email);
    await h.settle();
    h.clock.advance(30 * 60_000 + 1);
    const res = await reset(tokenFrom(h, "password-reset"), "a brand new passphrase");
    expect(errorCode(res)).toBe("INVALID_OR_EXPIRED_TOKEN");
  });

  it("keeps the link usable when the new password is refused", async () => {
    await register(new Browser(h.app));
    await forgot(account.email);
    await h.settle();
    const token = tokenFrom(h, "password-reset");
    expect((await reset(token, BREACHED_PASSWORD)).statusCode).toBe(400);
    expect((await reset(token, "short")).statusCode).toBe(400);
    expect((await reset(token, "a brand new passphrase")).statusCode).toBe(200);
  });

  it("lifts a sign-in lockout", async () => {
    const browser = new Browser(h.app);
    await register(browser);
    for (let i = 0; i < LOGIN_POLICY.maxFailures; i++) {
      await login(browser, { password: "wrong password!" });
    }
    expect((await login(browser)).statusCode).toBe(429);
    await forgot(account.email);
    await h.settle();
    await reset(tokenFrom(h, "password-reset"), "a brand new passphrase");
    expect((await login(browser, { password: "a brand new passphrase" })).statusCode).toBe(200);
  });

  it("accepts exactly one of many parallel uses of a link", async () => {
    await register(new Browser(h.app));
    await forgot(account.email);
    await h.settle();
    const token = tokenFrom(h, "password-reset");
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => reset(token, `new passphrase number ${String(i)}`)),
    );
    expect(results.filter((res) => res.statusCode === 200)).toHaveLength(1);
  });
});

describe("Redis unavailable (§15.4)", () => {
  it("fails auth closed with 503 while liveness stays up", async () => {
    const down = await startAuthApp(env, {
      // Nothing listens on port 1: the client never becomes ready.
      redisUrl: "redis://127.0.0.1:1/1",
      waitForRedis: false,
    });
    try {
      const browser = new Browser(down.app);
      const res = await login(browser);
      expect(res.statusCode).toBe(503);
      expect(errorCode(res)).toBe("SERVICE_UNAVAILABLE");
      expect((await browser.get("/v1/auth/session")).statusCode).toBe(503);
      expect((await down.app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    } finally {
      await down.app.close();
    }
  });
});
