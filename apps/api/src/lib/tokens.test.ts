import { describe, expect, it } from "vitest";
import { accountKey, generateToken, hashToken, hashTokenHex } from "./tokens.ts";

describe("tokens", () => {
  it("generates 256-bit base64url tokens that never repeat", () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateToken));
    expect(tokens.size).toBe(1000);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("hashes with SHA-256", () => {
    expect(hashTokenHex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(Buffer.from(hashToken("abc")).toString("hex")).toBe(hashTokenHex("abc"));
    expect(hashToken("abc")).toHaveLength(32);
  });

  it("derives account keys that do not contain the email", () => {
    const key = accountKey("anne@example.com");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toBe(hashTokenHex("anne@example.com"));
  });
});
