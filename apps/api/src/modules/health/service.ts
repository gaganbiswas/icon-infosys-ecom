import { withTimeout } from "../../lib/timeout.ts";

export interface ReadinessCheck {
  name: string;
  /** Resolves when the dependency is usable; rejects otherwise. */
  run: () => Promise<unknown>;
}

export type CheckStatus = "ok" | "fail";

export interface ReadinessResult {
  ready: boolean;
  checks: Record<string, CheckStatus>;
}

export const CHECK_TIMEOUT_MS = 2_000;

/** Runs every check in parallel, each with its own timeout. Never throws. */
export async function checkReadiness(
  checks: readonly ReadinessCheck[],
  timeoutMs = CHECK_TIMEOUT_MS,
): Promise<ReadinessResult> {
  // Promise.resolve().then() turns a synchronous throw inside run() into a rejection.
  const results = await Promise.allSettled(
    checks.map((c) => withTimeout(Promise.resolve().then(c.run), timeoutMs)),
  );
  const entries = checks.map((check, i) => {
    const status: CheckStatus = results[i]?.status === "fulfilled" ? "ok" : "fail";
    return [check.name, status] as const;
  });
  return {
    ready: entries.every(([, status]) => status === "ok"),
    checks: Object.fromEntries(entries),
  };
}
