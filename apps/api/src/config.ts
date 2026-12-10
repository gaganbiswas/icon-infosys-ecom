/**
 * Environment parsing (CLAUDE.md §11). The app refuses to start on missing or invalid configuration,
 * and errors name the variable but never echo its value (values may be secrets).
 *
 * DATABASE_MIGRATION_URL is deliberately absent: only the Prisma CLI uses it (prisma.config.ts).
 * The running API holds the DML-only app role and nothing more (§6).
 */
import { z } from "zod";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
const PLACEHOLDER = /change[-_]?me|replace[-_]?me|example|placeholder|^dev-/i;

const nonEmpty = z.string().trim().min(1, "is required");
// `abort: true` stops later checks from running (and `new URL()` throwing) on an unparseable value.
const url = (protocols: readonly string[]) =>
  z
    .string()
    .trim()
    .refine((value) => URL.canParse(value), { error: "must be a valid URL", abort: true })
    .refine((value) => protocols.includes(new URL(value).protocol), {
      error: `must use ${protocols.join(" or ")}`,
      abort: true,
    });
/** An origin: scheme + host (+ port), nothing else. */
const origin = url(["http:", "https:"]).refine(
  (value) => new URL(value).origin === value.replace(/\/$/, ""),
  "must be an origin (scheme://host[:port]) with no path, query or fragment",
);
const secret = z.string().min(32, "must be at least 32 characters");
const optionalNonEmpty = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === "" ? undefined : v));

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    HOST: z.string().trim().default("0.0.0.0"),
    LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
    /** Number of reverse-proxy hops to trust for client IPs (Nginx = 1). 0 trusts none. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),

    DATABASE_URL: url(["postgresql:", "postgres:"]),
    REDIS_URL: url(["redis:", "rediss:"]),

    SESSION_SECRET: secret,
    CSRF_SECRET: secret,
    /**
     * Shared with the storefront's server, which renders every customer's pages from one IP:
     * requests carrying it skip the per-IP limit. Required in production.
     */
    INTERNAL_API_TOKEN: optionalNonEmpty.pipe(secret.optional()),
    ENCRYPTION_KEY: z
      .string()
      .trim()
      .refine((v) => /^[A-Za-z0-9+/]+={0,2}$/.test(v), "must be base64")
      .refine((v) => Buffer.from(v, "base64").length === 32, "must decode to exactly 32 bytes"),

    STOREFRONT_URL: origin,
    ADMIN_URL: origin,
    API_URL: origin,
    CORS_ORIGINS: z
      .string()
      .trim()
      .transform((v) =>
        v
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
      )
      .pipe(z.array(origin).min(1, "must list at least one origin")),

    SMTP_HOST: nonEmpty,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535),
    SMTP_USER: optionalNonEmpty,
    SMTP_PASS: optionalNonEmpty,
    MAIL_FROM: nonEmpty,

    PAYMENT_PROVIDER: nonEmpty,
    PAYMENT_API_BASE_URL: optionalNonEmpty,
    PAYMENT_CLIENT_ID: optionalNonEmpty,
    PAYMENT_CLIENT_SECRET: optionalNonEmpty,
    PAYMENT_WEBHOOK_SECRET: optionalNonEmpty,

    STORAGE_DRIVER: z.enum(["local", "s3"]),
    /** local driver: directory for media files (public/ is served, private/ never is). */
    MEDIA_DIR: z.string().trim().min(1).default("var/media"),
    /** Public URL that public media keys are appended to. Defaults to API_URL + /media (local). */
    MEDIA_BASE_URL: optionalNonEmpty.pipe(url(["http:", "https:"]).optional()),
    S3_ENDPOINT: optionalNonEmpty.pipe(url(["http:", "https:"]).optional()),
    S3_REGION: z.string().trim().min(1).default("us-east-1"),
    S3_BUCKET: optionalNonEmpty,
    S3_ACCESS_KEY: optionalNonEmpty,
    S3_SECRET_KEY: optionalNonEmpty,
    /** Path-style URLs (endpoint/bucket/key), needed by most S3-compatible services. */
    S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("false"),

    DEFAULT_CURRENCY: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, "must be an ISO 4217 code such as INR")
      .default("INR"),
    SENTRY_DSN: optionalNonEmpty,
    /** k-anonymity check of new passwords against Have I Been Pwned (§5.1). Off only outside production. */
    PASSWORD_BREACH_CHECK: z.enum(["hibp", "off"]).default("hibp"),
  })
  .superRefine((env, ctx) => {
    const requireKeys = (keys: readonly (keyof typeof env)[], reason: string) => {
      for (const key of keys) {
        if (env[key] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `is required ${reason}`,
            params: { conditional: true },
          });
        }
      }
    };
    if (env.PAYMENT_PROVIDER !== "mock") {
      requireKeys(
        [
          "PAYMENT_API_BASE_URL",
          "PAYMENT_CLIENT_ID",
          "PAYMENT_CLIENT_SECRET",
          "PAYMENT_WEBHOOK_SECRET",
        ],
        "when PAYMENT_PROVIDER is not mock",
      );
    }
    if (env.STORAGE_DRIVER === "s3") {
      requireKeys(
        ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "MEDIA_BASE_URL"],
        "when STORAGE_DRIVER is s3",
      );
    }
    if (
      env.INTERNAL_API_TOKEN !== undefined &&
      [env.SESSION_SECRET, env.CSRF_SECRET].includes(env.INTERNAL_API_TOKEN)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["INTERNAL_API_TOKEN"],
        message: "must differ from SESSION_SECRET and CSRF_SECRET",
      });
    }
    if (env.SESSION_SECRET === env.CSRF_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["CSRF_SECRET"],
        message: "must differ from SESSION_SECRET",
      });
    }

    if (env.NODE_ENV !== "production") return;
    // Production hardening (§7): HTTPS everywhere, no dev placeholders, no mock payments.
    for (const key of ["STOREFRONT_URL", "ADMIN_URL", "API_URL"] as const) {
      if (!env[key].startsWith("https://"))
        ctx.addIssue({ code: "custom", path: [key], message: "must use https in production" });
    }
    for (const key of ["MEDIA_BASE_URL", "S3_ENDPOINT"] as const) {
      const value = env[key];
      if (value !== undefined && !value.startsWith("https://"))
        ctx.addIssue({ code: "custom", path: [key], message: "must use https in production" });
    }
    if (env.CORS_ORIGINS.some((o) => !o.startsWith("https://"))) {
      ctx.addIssue({
        code: "custom",
        path: ["CORS_ORIGINS"],
        message: "must use https origins in production",
      });
    }
    requireKeys(["INTERNAL_API_TOKEN"], "in production");
    for (const key of ["SESSION_SECRET", "CSRF_SECRET", "INTERNAL_API_TOKEN"] as const) {
      const value = env[key];
      if (value !== undefined && PLACEHOLDER.test(value))
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "looks like a placeholder; generate a real secret",
        });
    }
    if (env.PAYMENT_PROVIDER === "mock") {
      ctx.addIssue({
        code: "custom",
        path: ["PAYMENT_PROVIDER"],
        message: "cannot be mock in production",
      });
    }
    if (env.PASSWORD_BREACH_CHECK === "off") {
      ctx.addIssue({
        code: "custom",
        path: ["PASSWORD_BREACH_CHECK"],
        message: "cannot be off in production",
      });
    }
  });

type Env = z.infer<typeof schema>;

export interface Config {
  env: Env["NODE_ENV"];
  isProduction: boolean;
  host: string;
  port: number;
  logLevel: Env["LOG_LEVEL"];
  trustProxyHops: number;
  databaseUrl: string;
  redisUrl: string;
  corsOrigins: readonly string[];
  urls: { storefront: string; admin: string; api: string };
  /** SESSION_SECRET signs cookies; CSRF_SECRET keys the CSRF token HMAC. */
  secrets: { session: string; csrf: string; internalApi?: string };
  smtp: { host: string; port: number; user?: string; pass?: string; from: string };
  passwordBreachCheck: Env["PASSWORD_BREACH_CHECK"];
  /** OpenAPI document at /v1/docs/openapi.json; never served in production (§8). */
  docsEnabled: boolean;
  storage: StorageConfig;
  /** ISO 4217, e.g. INR (§5.6). */
  defaultCurrency: string;
}

export type StorageConfig =
  | { driver: "local"; dir: string; publicBaseUrl: string }
  | {
      driver: "s3";
      endpoint: string;
      region: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      forcePathStyle: boolean;
      publicBaseUrl: string;
    };

function storageConfig(env: Env): StorageConfig {
  const trim = (value: string) => value.replace(/\/+$/, "");
  if (env.STORAGE_DRIVER === "local") {
    return {
      driver: "local",
      dir: env.MEDIA_DIR,
      publicBaseUrl: trim(env.MEDIA_BASE_URL ?? `${env.API_URL}/media`),
    };
  }
  // superRefine has already required these when the driver is s3.
  const required = (value: string | undefined, key: string): string => {
    if (value === undefined)
      throw new ConfigError([`${key} is required when STORAGE_DRIVER is s3`]);
    return value;
  };
  return {
    driver: "s3",
    endpoint: required(env.S3_ENDPOINT, "S3_ENDPOINT"),
    region: env.S3_REGION,
    bucket: required(env.S3_BUCKET, "S3_BUCKET"),
    accessKeyId: required(env.S3_ACCESS_KEY, "S3_ACCESS_KEY"),
    secretAccessKey: required(env.S3_SECRET_KEY, "S3_SECRET_KEY"),
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    publicBaseUrl: trim(required(env.MEDIA_BASE_URL, "MEDIA_BASE_URL")),
  };
}

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "ConfigError";
    this.issues = issues;
  }
}

/** Parses and validates the environment. Throws ConfigError listing every problem at once. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Only the variable name and the rule; never the received value.
    const issues = result.error.issues.map((issue) => {
      const key = issue.path.join(".") || "(environment)";
      const raw = typeof issue.path[0] === "string" ? source[issue.path[0]] : "";
      // Conditional rules already say why a variable is needed; any other rule failing on an unset
      // variable (e.g. "invalid option", "must be a valid URL") really means "is required".
      const unset = raw === undefined || raw.trim() === "";
      const conditional = issue.code === "custom" && issue.params?.conditional === true;
      const message = unset && !conditional ? "is required" : issue.message;
      return `${key} ${message}`;
    });
    throw new ConfigError(issues);
  }
  const env = result.data;
  return {
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === "production",
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    corsOrigins: env.CORS_ORIGINS,
    urls: { storefront: env.STOREFRONT_URL, admin: env.ADMIN_URL, api: env.API_URL },
    secrets: {
      session: env.SESSION_SECRET,
      csrf: env.CSRF_SECRET,
      ...(env.INTERNAL_API_TOKEN === undefined ? {} : { internalApi: env.INTERNAL_API_TOKEN }),
    },
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      ...(env.SMTP_USER === undefined ? {} : { user: env.SMTP_USER }),
      ...(env.SMTP_PASS === undefined ? {} : { pass: env.SMTP_PASS }),
      from: env.MAIL_FROM,
    },
    passwordBreachCheck: env.PASSWORD_BREACH_CHECK,
    docsEnabled: env.NODE_ENV !== "production",
    storage: storageConfig(env),
    defaultCurrency: env.DEFAULT_CURRENCY,
  };
}
