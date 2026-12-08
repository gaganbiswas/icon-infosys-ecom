import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, verifyPassword } from "./password.ts";

describe("password hashing", () => {
  it("produces an Argon2id hash with the required parameters", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(needsRehash(hash)).toBe(false);
  });

  it("salts every hash", async () => {
    const [a, b] = await Promise.all([
      hashPassword("same password"),
      hashPassword("same password"),
    ]);
    expect(a).not.toBe(b);
  });

  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("O'Brien-Anne-Marie 🔒 2026");
    expect(await verifyPassword(hash, "O'Brien-Anne-Marie 🔒 2026")).toBe(true);
    expect(await verifyPassword(hash, "o'brien-anne-marie 🔒 2026")).toBe(false);
    expect(await verifyPassword(hash, "")).toBe(false);
  });

  it("returns false instead of throwing for a malformed hash", async () => {
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });

  it("flags weaker legacy parameters for rehashing", () => {
    const weaker =
      "$argon2id$v=19$m=4096,t=1,p=1$c29tZXNhbHRzb21lc2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g";
    expect(needsRehash(weaker)).toBe(true);
  });
});
