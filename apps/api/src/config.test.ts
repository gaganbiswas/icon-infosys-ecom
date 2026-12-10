import { describe, expect, it } from "vitest";
import { validEnv } from "../test/helpers.ts";
import { ConfigError, loadConfig } from "./config.ts";

function issuesFor(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  throw new Error("expected loadConfig to throw");
}

const HTTPS = {
  STOREFRONT_URL: "https://www.example.com",
  ADMIN_URL: "https://admin.example.com",
  API_URL: "https://api.example.com",
  CORS_ORIGINS: "https://www.example.com,https://admin.example.com",
  SESSION_SECRET: "k3Jx9q2Lm7Vt0Rb5Yw8Hn1Cd4Fg6Sa3Ze7Qp",
  CSRF_SECRET: "Tz8Wq1Ny5Ub2Ix7Ok0Lp4Ma9Rs3Dc6Ve1Bf",
  INTERNAL_API_TOKEN: "Gm4Pz7Kq2Wv9Xc1Rt6Yb3Nh8Js5Ld0Fa2Ue",
  PAYMENT_PROVIDER: "truelayer",
  PAYMENT_API_BASE_URL: "https://pay.example.com",
  PAYMENT_CLIENT_ID: "id",
  PAYMENT_CLIENT_SECRET: "secret",
  PAYMENT_WEBHOOK_SECRET: "whsec",
};

describe("loadConfig", () => {
  it("parses a valid environment and applies defaults", () => {
    const config = loadConfig(validEnv({ PORT: undefined }));
    expect(config.port).toBe(4000);
    expect(config.host).toBe("0.0.0.0");
    expect(config.logLevel).toBe("info");
    expect(config.trustProxyHops).toBe(0);
    expect(config.corsOrigins).toEqual(["http://localhost:3000", "http://localhost:5174"]);
    expect(config.isProduction).toBe(false);
    expect(config.passwordBreachCheck).toBe("hibp");
    expect(config.docsEnabled).toBe(true);
    expect(config.smtp).toEqual({
      host: "127.0.0.1",
      port: 1025,
      from: "Icon Infosys <no-reply@localhost>",
    });
  });

  it("reports every missing variable at once", () => {
    const issues = issuesFor({});
    for (const key of [
      "NODE_ENV",
      "DATABASE_URL",
      "REDIS_URL",
      "SESSION_SECRET",
      "CSRF_SECRET",
      "ENCRYPTION_KEY",
      "STOREFRONT_URL",
      "CORS_ORIGINS",
      "SMTP_HOST",
      "MAIL_FROM",
      "PAYMENT_PROVIDER",
      "STORAGE_DRIVER",
    ]) {
      expect(issues).toContain(`${key} is required`);
    }
  });

  it("never echoes a rejected value, which may be a secret", () => {
    const error = (() => {
      try {
        loadConfig(
          validEnv({
            SESSION_SECRET: "hunter2-but-short",
            DATABASE_URL: "mysql://u:pw-SECRET@h/db",
          }),
        );
      } catch (e) {
        return e as Error;
      }
      throw new Error("expected a ConfigError");
    })();
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).not.toContain("hunter2");
    expect(error.message).not.toContain("pw-SECRET");
    expect(error.message).toContain("SESSION_SECRET must be at least 32 characters");
    expect(error.message).toContain("DATABASE_URL must use postgresql: or postgres:");
  });

  it.each(["", "   ", "not a url", "://", "postgresql//missing-colon"])(
    "reports (never crashes on) an unparseable URL: %j",
    (value) => {
      const issues = issuesFor(
        validEnv({
          DATABASE_URL: value,
          API_URL: value,
          CORS_ORIGINS: `http://a.test,${value.trim() || "x"}`,
        }),
      );
      expect(issues.some((i) => i.startsWith("DATABASE_URL"))).toBe(true);
      expect(issues.some((i) => i.startsWith("API_URL"))).toBe(true);
      expect(issues.some((i) => i.startsWith("CORS_ORIGINS"))).toBe(true);
    },
  );

  it.each([
    ["not base64", "%%%%"],
    ["16 bytes", Buffer.alloc(16).toString("base64")],
    ["33 bytes", Buffer.alloc(33).toString("base64")],
  ])("rejects an ENCRYPTION_KEY that is %s", (_label, value) => {
    expect(
      issuesFor(validEnv({ ENCRYPTION_KEY: value })).some((i) => i.startsWith("ENCRYPTION_KEY")),
    ).toBe(true);
  });

  it("rejects CORS origins with a path, and an empty list", () => {
    expect(issuesFor(validEnv({ CORS_ORIGINS: "http://localhost:3000/shop" })).join()).toContain(
      "CORS_ORIGINS",
    );
    expect(issuesFor(validEnv({ CORS_ORIGINS: " , " })).join()).toContain("CORS_ORIGINS");
  });

  it("trims whitespace around list entries", () => {
    expect(
      loadConfig(validEnv({ CORS_ORIGINS: " http://a.test , http://b.test " })).corsOrigins,
    ).toEqual(["http://a.test", "http://b.test"]);
  });

  it("requires provider credentials unless PAYMENT_PROVIDER is mock", () => {
    const issues = issuesFor(validEnv({ PAYMENT_PROVIDER: "truelayer" }));
    expect(issues).toContain("PAYMENT_CLIENT_SECRET is required when PAYMENT_PROVIDER is not mock");
    expect(issues).toContain(
      "PAYMENT_WEBHOOK_SECRET is required when PAYMENT_PROVIDER is not mock",
    );
  });

  it("requires S3 settings when STORAGE_DRIVER is s3", () => {
    expect(issuesFor(validEnv({ STORAGE_DRIVER: "s3" }))).toContain(
      "S3_BUCKET is required when STORAGE_DRIVER is s3",
    );
  });

  it("treats empty optional values as unset", () => {
    expect(issuesFor(validEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "" }))).toContain(
      "S3_BUCKET is required when STORAGE_DRIVER is s3",
    );
  });

  it("requires the session and CSRF secrets to differ", () => {
    expect(issuesFor(validEnv({ CSRF_SECRET: "s".repeat(48) }))).toContain(
      "CSRF_SECRET must differ from SESSION_SECRET",
    );
  });

  it("keeps the internal API token optional outside production, but distinct and long", () => {
    expect(loadConfig(validEnv()).secrets.internalApi).toBeUndefined();
    expect(loadConfig(validEnv({ INTERNAL_API_TOKEN: "i".repeat(40) })).secrets.internalApi).toBe(
      "i".repeat(40),
    );
    expect(issuesFor(validEnv({ INTERNAL_API_TOKEN: "short" })).join("\n")).toContain(
      "INTERNAL_API_TOKEN",
    );
    const env = validEnv();
    expect(issuesFor({ ...env, INTERNAL_API_TOKEN: env.SESSION_SECRET })).toContain(
      "INTERNAL_API_TOKEN must differ from SESSION_SECRET and CSRF_SECRET",
    );
  });

  it("rejects an invalid PORT and LOG_LEVEL", () => {
    const issues = issuesFor(validEnv({ PORT: "70000", LOG_LEVEL: "loud" })).join("\n");
    expect(issues).toContain("PORT");
    expect(issues).toContain("LOG_LEVEL");
  });

  describe("in production", () => {
    it("accepts a hardened environment", () => {
      expect(loadConfig(validEnv({ NODE_ENV: "production", ...HTTPS })).isProduction).toBe(true);
    });

    it("requires https everywhere", () => {
      const issues = issuesFor(
        validEnv({
          NODE_ENV: "production",
          ...HTTPS,
          API_URL: "http://api.example.com",
          CORS_ORIGINS: "http://www.example.com",
        }),
      );
      expect(issues).toContain("API_URL must use https in production");
      expect(issues).toContain("CORS_ORIGINS must use https origins in production");
    });

    it("requires the internal API token", () => {
      expect(
        issuesFor(validEnv({ NODE_ENV: "production", ...HTTPS, INTERNAL_API_TOKEN: "" })),
      ).toContain("INTERNAL_API_TOKEN is required in production");
    });

    it("never serves API docs", () => {
      expect(loadConfig(validEnv({ NODE_ENV: "production", ...HTTPS })).docsEnabled).toBe(false);
    });

    it("refuses turning off the breached-password check", () => {
      expect(
        issuesFor(validEnv({ NODE_ENV: "production", ...HTTPS, PASSWORD_BREACH_CHECK: "off" })),
      ).toContain("PASSWORD_BREACH_CHECK cannot be off in production");
    });

    it("refuses the mock payment provider", () => {
      expect(
        issuesFor(validEnv({ NODE_ENV: "production", ...HTTPS, PAYMENT_PROVIDER: "mock" })),
      ).toContain("PAYMENT_PROVIDER cannot be mock in production");
    });

    it("refuses placeholder secrets", () => {
      expect(
        issuesFor(
          validEnv({
            NODE_ENV: "production",
            ...HTTPS,
            SESSION_SECRET: "change-me-change-me-change-me-change-me",
          }),
        ),
      ).toContain("SESSION_SECRET looks like a placeholder; generate a real secret");
    });
  });
});
