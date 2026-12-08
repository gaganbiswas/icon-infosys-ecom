import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const PRISMA_CLI = require.resolve("prisma/build/index.js");
const API_ROOT = path.resolve(import.meta.dirname, "..");

/**
 * Runs the Prisma CLI against `migrationUrl` (prisma.config.ts reads DATABASE_MIGRATION_URL).
 * Throws with the CLI's output on a non-zero exit.
 */
export function prismaCli(args: string[], migrationUrl: string): string {
  try {
    return execFileSync(process.execPath, [PRISMA_CLI, ...args], {
      cwd: API_ROOT,
      env: { ...process.env, DATABASE_MIGRATION_URL: migrationUrl },
      encoding: "utf8",
      stdio: "pipe",
    });
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string; status?: number };
    throw new Error(
      `prisma ${args.join(" ")} exited with ${String(output.status)}:\n${output.stdout ?? ""}${output.stderr ?? ""}`,
      { cause: error },
    );
  }
}
