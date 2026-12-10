import { describe, expect, it } from "vitest";
import {
  emailSchema,
  emailTokenSchema,
  fullNameSchema,
  loginRequestSchema,
  newPasswordSchema,
  phoneSchema,
  registerRequestSchema,
} from "./auth.ts";

const valid = {
  fullName: "Anne-Marie O'Brien",
  email: "anne@example.com",
  phone: "98765 43210",
  password: "correct horse battery",
};

describe("emailSchema", () => {
  it("trims, lower-cases and strips zero-width characters", () => {
    expect(emailSchema.parse("  Anne.O'Brien@Example.COM \u200B")).toBe("anne.o'brien@example.com");
  });

  it("rejects malformed and overlong addresses", () => {
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
    expect(emailSchema.safeParse(`${"a".repeat(250)}@example.com`).success).toBe(false);
  });
});

describe("fullNameSchema", () => {
  it("keeps apostrophes, hyphens, accents and emoji; tidies whitespace", () => {
    expect(fullNameSchema.parse("  Anne-Marie   O'Brien ")).toBe("Anne-Marie O'Brien");
    expect(fullNameSchema.parse("Zoë Ñúñez 🎉")).toBe("Zoë Ñúñez 🎉");
  });

  it("rejects empty names, control characters and names over 200 characters", () => {
    expect(fullNameSchema.safeParse("   ").success).toBe(false);
    expect(fullNameSchema.safeParse("Anne\u0007").success).toBe(false);
    expect(fullNameSchema.safeParse("a".repeat(201)).success).toBe(false);
    expect(fullNameSchema.safeParse("🎉".repeat(200)).success).toBe(true);
  });
});

describe("phoneSchema", () => {
  it("stores Indian national and international numbers in E.164", () => {
    expect(phoneSchema.parse("98765 43210")).toBe("+919876543210");
    expect(phoneSchema.parse("098765 43210")).toBe("+919876543210");
    expect(phoneSchema.parse("+91 98765 43210")).toBe("+919876543210");
    expect(phoneSchema.parse("033 2229 1234")).toBe("+913322291234");
    expect(phoneSchema.parse("+44 20 7946 0958")).toBe("+442079460958");
    expect(phoneSchema.parse("+1 650-253-0000")).toBe("+16502530000");
    expect(phoneSchema.parse("+33 1 42 68 53 00")).toBe("+33142685300");
  });

  it("rejects numbers that are not valid", () => {
    expect(phoneSchema.safeParse("12345").success).toBe(false);
    expect(phoneSchema.safeParse("+44 7911 12345").success).toBe(false);
    expect(phoneSchema.safeParse("98765 4321").success).toBe(false);
    expect(phoneSchema.safeParse("").success).toBe(false);
    expect(phoneSchema.safeParse("0".repeat(40)).success).toBe(false);
  });
});

describe("newPasswordSchema", () => {
  it("counts characters as people do and has no composition rules", () => {
    expect(newPasswordSchema.safeParse("aaaaaaaaaa").success).toBe(true);
    expect(newPasswordSchema.safeParse("aaaaaaaaa").success).toBe(false);
    // 10 emoji are 20 UTF-16 units but 10 characters.
    expect(newPasswordSchema.safeParse("🔒".repeat(9)).success).toBe(false);
    expect(newPasswordSchema.safeParse("🔒".repeat(10)).success).toBe(true);
    expect(newPasswordSchema.safeParse("a".repeat(257)).success).toBe(false);
  });

  it("never trims or changes the password", () => {
    expect(newPasswordSchema.parse("  spaced pass  ")).toBe("  spaced pass  ");
  });
});

describe("request objects", () => {
  it("parses a registration into stored forms", () => {
    expect(registerRequestSchema.parse({ ...valid, email: " Anne@Example.com " })).toEqual({
      ...valid,
      email: "anne@example.com",
      phone: "+919876543210",
    });
  });

  it("rejects unknown fields", () => {
    expect(registerRequestSchema.safeParse({ ...valid, role: "SUPER_ADMIN" }).success).toBe(false);
    expect(
      loginRequestSchema.safeParse({ email: valid.email, password: "x", isAdmin: true }).success,
    ).toBe(false);
  });

  it("defaults rememberMe to false", () => {
    expect(loginRequestSchema.parse({ email: valid.email, password: "x" }).rememberMe).toBe(false);
  });

  it("accepts only well-formed email tokens", () => {
    expect(emailTokenSchema.safeParse("A".repeat(43)).success).toBe(true);
    expect(emailTokenSchema.safeParse("A".repeat(42)).success).toBe(false);
    expect(emailTokenSchema.safeParse(`${"A".repeat(42)}=`).success).toBe(false);
  });
});
