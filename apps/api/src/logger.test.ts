import { describe, expect, it } from "vitest";
import { capturingLogger, testConfig } from "../test/helpers.ts";
import { REDACTED, loggerOptions, redactUrl, requestIdFrom } from "./logger.ts";

describe("redactUrl", () => {
  it("drops the query string but keeps the path", () => {
    expect(redactUrl("/v1/auth/verify?token=abc123&x=1")).toBe(`/v1/auth/verify?${REDACTED}`);
    expect(redactUrl("/healthz")).toBe("/healthz");
  });
});

describe("requestIdFrom", () => {
  it("reuses a well-formed upstream ID", () => {
    expect(requestIdFrom("0f3c9a5e2b7d4c18a6e1f0b9d2c4e7a1")).toBe(
      "0f3c9a5e2b7d4c18a6e1f0b9d2c4e7a1",
    );
  });

  it.each([
    undefined,
    "",
    "short",
    "<script>alert(1)</script>",
    "a".repeat(65),
    ["abcdefgh", "ijklmnop"],
  ])("replaces %j with a fresh UUID", (header) => {
    expect(requestIdFrom(header)).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("loggerOptions", () => {
  it("pretty-prints only in development when pino-pretty is installed", () => {
    expect(loggerOptions({ env: "development", logLevel: "info" }, () => true).transport).toEqual({
      target: "pino-pretty",
    });
    expect(
      loggerOptions({ env: "development", logLevel: "info" }, () => false).transport,
    ).toBeUndefined();
    expect(
      loggerOptions({ env: "production", logLevel: "info" }, () => true).transport,
    ).toBeUndefined();
  });
});

describe("log redaction", () => {
  it("censors credentials and personal data at any of the first three levels", () => {
    const { logger, lines } = capturingLogger(testConfig());
    logger.info(
      {
        email: "jane@example.com",
        user: { phone: "+447700900123", password: "hunter2", fullName: "Jane O'Brien" },
        body: { address: { postcode: "SW1A 1AA" } },
        token: "tok_live_123",
      },
      "signup",
    );
    const line = lines().join("\n");
    for (const secret of [
      "jane@example.com",
      "+447700900123",
      "hunter2",
      "Jane O'Brien",
      "SW1A 1AA",
      "tok_live_123",
    ]) {
      expect(line).not.toContain(secret);
    }
    expect(line).toContain(REDACTED);
  });

  it("keeps non-sensitive fields", () => {
    const { logger, lines } = capturingLogger(testConfig());
    logger.info({ orderNumber: "ICON-2026-000123" }, "order");
    expect(lines().join()).toContain("ICON-2026-000123");
  });
});
