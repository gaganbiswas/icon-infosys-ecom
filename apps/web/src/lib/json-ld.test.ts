import { describe, expect, it } from "vitest";
import { schemaPrice, serializeJsonLd } from "./json-ld";

describe("serializeJsonLd", () => {
  it("cannot be broken out of with product text", () => {
    const text = serializeJsonLd({ name: "</script><script>alert(1)</script> & \u2028" });
    expect(text).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(text)).toEqual({ name: "</script><script>alert(1)</script> & \u2028" });
  });
});

describe("schemaPrice", () => {
  it("writes major units with the currency's decimals", () => {
    expect(schemaPrice({ amountMinor: 12_499_000, currency: "INR" })).toBe("124990.00");
    expect(schemaPrice({ amountMinor: 1500, currency: "JPY" })).toBe("1500");
  });
});
