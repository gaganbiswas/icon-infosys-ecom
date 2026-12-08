/**
 * Prisma CLI configuration (migrate, generate, studio). The CLI connects with the migration role
 * (DATABASE_MIGRATION_URL, DDL rights); the running API only ever uses DATABASE_URL (DML only, §6).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer loads .env itself. Real environments set variables directly.
const rootEnv = path.resolve(import.meta.dirname, "..", "..", ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: "prisma/schema.prisma",
  // `prisma db seed` runs the same script as `npm run db:seed`.
  migrations: { path: "prisma/migrations", seed: "node prisma/seed.ts" },
  datasource: {
    // `prisma generate` needs no database, so the URL is optional here; migrate commands fail
    // clearly without it.
    url: process.env.DATABASE_MIGRATION_URL ?? "",
  },
});
