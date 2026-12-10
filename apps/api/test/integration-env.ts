/**
 * Connection settings for integration tests: the dedicated *_test database and a Redis logical
 * database other than 0 (both emptied between tests). Values come from the environment, else from the repo's .env.
 */
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT_ENV = path.resolve(import.meta.dirname, "..", "..", "..", ".env");

export interface IntegrationEnv {
  /** icon_app: what the API uses (DML only). */
  databaseUrl: string;
  /** icon_migrator: migrations and test clean-up (TRUNCATE). */
  migrationUrl: string;
  /** A Redis logical database that tests may flush; never 0, the one development uses. */
  redisUrl: string;
  /** The dev stack's S3 mock; tests refuse any endpoint that is not on this machine. */
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
  };
}

/** Tests write to the bucket, so they refuse a real (non-local) S3 endpoint. */
export function assertLocalS3(endpoint: string): void {
  const host = new URL(endpoint).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
    throw new Error(
      `Refusing to run integration tests against S3 at ${host}: use the dev S3 mock.`,
    );
  }
}

/** Tests empty the database, so they refuse anything but a database named *_test. */
export function assertTestDatabase(url: string): void {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against database "${name}": its name must end in _test.`,
    );
  }
}

/** Tests flush Redis, so they refuse database 0 (the default, used by development). */
export function assertTestRedis(url: string): void {
  const index = Number(new URL(url).pathname.slice(1) || "0");
  if (!Number.isInteger(index) || index === 0) {
    throw new Error(
      "Refusing to run integration tests against Redis database 0: use another index.",
    );
  }
}

export function integrationEnv(): IntegrationEnv {
  // loadEnvFile never overwrites variables that are already set (e.g. by CI).
  if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
  const { TEST_DATABASE_URL, TEST_DATABASE_MIGRATION_URL, TEST_REDIS_URL } = process.env;
  const { S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY } = process.env;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) {
    throw new Error(
      "Integration tests need S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY (the dev " +
        "S3 mock). Copy them from .env.example and run `npm run infra:up`.",
    );
  }
  assertLocalS3(S3_ENDPOINT);
  if (!TEST_DATABASE_URL || !TEST_DATABASE_MIGRATION_URL || !TEST_REDIS_URL) {
    throw new Error(
      "Integration tests need TEST_DATABASE_URL, TEST_DATABASE_MIGRATION_URL and TEST_REDIS_URL. " +
        "Run `cp .env.example .env` and `npm run infra:up`.",
    );
  }
  assertTestDatabase(TEST_DATABASE_URL);
  assertTestDatabase(TEST_DATABASE_MIGRATION_URL);
  assertTestRedis(TEST_REDIS_URL);
  return {
    databaseUrl: TEST_DATABASE_URL,
    migrationUrl: TEST_DATABASE_MIGRATION_URL,
    redisUrl: TEST_REDIS_URL,
    s3: {
      endpoint: S3_ENDPOINT,
      region: S3_REGION ?? "us-east-1",
      bucket: S3_BUCKET,
      accessKeyId: S3_ACCESS_KEY,
      secretAccessKey: S3_SECRET_KEY,
      forcePathStyle: true,
    },
  };
}
