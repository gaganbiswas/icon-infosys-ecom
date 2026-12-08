/**
 * Connection settings for integration tests: the dedicated *_test database (emptied between
 * tests) and the dev Redis. Values come from the environment, else from the repo's .env.
 */
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT_ENV = path.resolve(import.meta.dirname, "..", "..", "..", ".env");

export interface IntegrationEnv {
  /** icon_app: what the API uses (DML only). */
  databaseUrl: string;
  /** icon_migrator: migrations and test clean-up (TRUNCATE). */
  migrationUrl: string;
  redisUrl: string;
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

export function integrationEnv(): IntegrationEnv {
  // loadEnvFile never overwrites variables that are already set (e.g. by CI).
  if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
  const { TEST_DATABASE_URL, TEST_DATABASE_MIGRATION_URL, REDIS_URL } = process.env;
  if (!TEST_DATABASE_URL || !TEST_DATABASE_MIGRATION_URL || !REDIS_URL) {
    throw new Error(
      "Integration tests need TEST_DATABASE_URL, TEST_DATABASE_MIGRATION_URL and REDIS_URL. " +
        "Run `cp .env.example .env` and `npm run infra:up`.",
    );
  }
  assertTestDatabase(TEST_DATABASE_URL);
  assertTestDatabase(TEST_DATABASE_MIGRATION_URL);
  return {
    databaseUrl: TEST_DATABASE_URL,
    migrationUrl: TEST_DATABASE_MIGRATION_URL,
    redisUrl: REDIS_URL,
  };
}
