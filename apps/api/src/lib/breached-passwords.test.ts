import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { HIBP_RANGE_URL, hibpChecker } from "./breached-passwords.ts";

const PASSWORD = "password123456";
const SHA1 = createHash("sha1").update(PASSWORD).digest("hex").toUpperCase();
const PREFIX = SHA1.slice(0, 5);
const SUFFIX = SHA1.slice(5);

function checker(respond: (url: string, init?: RequestInit) => Promise<Response>) {
  const logger = { warn: vi.fn() };
  const fetch = vi.fn(respond);
  return { check: hibpChecker({ logger, fetch: fetch as typeof globalThis.fetch }), logger, fetch };
}

describe("hibpChecker", () => {
  it("sends only the 5-character hash prefix, with padding requested", async () => {
    const { check, fetch } = checker(() => Promise.resolve(new Response("")));
    await check.isBreached(PASSWORD);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${HIBP_RANGE_URL}${PREFIX}`);
    expect(url).not.toContain(SUFFIX);
    expect(new Headers(init?.headers).get("add-padding")).toBe("true");
  });

  it("reports a password whose suffix is listed", async () => {
    const { check } = checker(() =>
      Promise.resolve(new Response(`0000000000000000000000000000000000A:3\r\n${SUFFIX}:42\r\n`)),
    );
    expect(await check.isBreached(PASSWORD)).toBe(true);
  });

  it("ignores padding entries (count 0) and unlisted suffixes", async () => {
    const { check } = checker(() => Promise.resolve(new Response(`${SUFFIX}:0\r\nABC:5\r\n`)));
    expect(await check.isBreached(PASSWORD)).toBe(false);
  });

  it("fails open, with a warning, on errors, timeouts and bad responses", async () => {
    for (const respond of [
      () => Promise.reject(new Error("network down")),
      () => Promise.reject(new DOMException("timed out", "TimeoutError")),
      () => Promise.resolve(new Response("", { status: 503 })),
    ]) {
      const { check, logger } = checker(respond);
      expect(await check.isBreached(PASSWORD)).toBe(false);
      expect(logger.warn).toHaveBeenCalledOnce();
    }
  });

  it("never logs the password", async () => {
    const { check, logger } = checker(() => Promise.reject(new Error("down")));
    await check.isBreached(PASSWORD);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(PASSWORD);
  });
});
