import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import type { IntegrationEnv } from "./integration-env.ts";

export interface TestDatabases {
  /** icon_app, exactly as the API connects. */
  app: PrismaClient;
  /** icon_migrator: table owner, used only to empty tables between tests. */
  migrator: PrismaClient;
  disconnect: () => Promise<void>;
}

export function connectTestDatabases(env: IntegrationEnv): TestDatabases {
  const app = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.databaseUrl, max: 20 }),
  });
  const migrator = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.migrationUrl, max: 2 }),
  });
  return {
    app,
    migrator,
    disconnect: async () => {
      await Promise.all([app.$disconnect(), migrator.$disconnect()]);
    },
  };
}

/** Empties every table and restarts the order/RMA number sequences. */
export async function resetDatabase(migrator: PrismaClient): Promise<void> {
  await migrator.$executeRaw`
    DO $$
    BEGIN
      EXECUTE (
        SELECT 'TRUNCATE TABLE ' || string_agg(format('public.%I', tablename), ', ') || ' CASCADE'
        FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
      );
      ALTER SEQUENCE public.order_number_seq RESTART;
      ALTER SEQUENCE public.rma_number_seq RESTART;
    END
    $$`;
}
