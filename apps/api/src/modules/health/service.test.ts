import { describe, expect, it } from "vitest";
import { checkReadiness } from "./service.ts";

const ok = () => Promise.resolve();
const fail = () => Promise.reject(new Error("connection refused"));
const hang = () => new Promise<never>(() => undefined);

describe("checkReadiness", () => {
  it("is ready when every check passes", async () => {
    await expect(
      checkReadiness([
        { name: "database", run: ok },
        { name: "redis", run: ok },
      ]),
    ).resolves.toEqual({
      ready: true,
      checks: { database: "ok", redis: "ok" },
    });
  });

  it("is not ready when any check fails, and reports which", async () => {
    await expect(
      checkReadiness([
        { name: "database", run: ok },
        { name: "redis", run: fail },
      ]),
    ).resolves.toEqual({
      ready: false,
      checks: { database: "ok", redis: "fail" },
    });
  });

  it("treats a check that hangs as failed once it times out", async () => {
    const started = Date.now();
    const result = await checkReadiness([{ name: "database", run: hang }], 50);
    expect(result).toEqual({ ready: false, checks: { database: "fail" } });
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("treats a check that throws synchronously as failed instead of throwing", async () => {
    const throws = (): Promise<unknown> => {
      throw new Error("boom");
    };
    await expect(checkReadiness([{ name: "x", run: throws }])).resolves.toEqual({
      ready: false,
      checks: { x: "fail" },
    });
  });

  it("is ready with no checks", async () => {
    await expect(checkReadiness([])).resolves.toEqual({ ready: true, checks: {} });
  });
});
