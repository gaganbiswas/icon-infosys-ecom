import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./proxy";

const base = { apiOrigin: "https://api.example.in", mediaOrigins: ["https://api.example.in"] };

describe("contentSecurityPolicy", () => {
  it("allows scripts only with this request's nonce in production", () => {
    const csp = contentSecurityPolicy("abc123", { ...base, development: false, production: true });
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("style-src 'self' 'nonce-abc123'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://api.example.in");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("relaxes only what development tooling needs", () => {
    const csp = contentSecurityPolicy("abc123", { ...base, development: true, production: false });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});
