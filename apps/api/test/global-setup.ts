/** Vitest global setup: bring the test database up to the latest migration before any test. */
import { integrationEnv } from "./integration-env.ts";
import { prismaCli } from "./prisma-cli.ts";

export default function setup(): void {
  const { migrationUrl } = integrationEnv();
  try {
    prismaCli(["migrate", "deploy"], migrationUrl);
  } catch (error) {
    throw new Error("Could not migrate the test database. Is `npm run infra:up` running?", {
      cause: error,
    });
  }
}
