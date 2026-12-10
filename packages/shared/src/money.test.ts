import { describe, expect, it } from "vitest";
import { formatMoney, formatPrice, minorDigits, savingPercent } from "./money.ts";

const inr = (amountMinor: number) => ({ amountMinor, currency: "INR" });

describe("money formatting", () => {
  it("formats paise as rupees with Indian digit grouping", () => {
    expect(formatMoney(inr(12_499_000))).toBe("₹1,24,990.00");
    expect(formatMoney(inr(1_000_000_000))).toBe("₹1,00,00,000.00");
    expect(formatMoney(inr(299_950))).toBe("₹2,999.50");
    expect(formatMoney(inr(5))).toBe("₹0.05");
    expect(formatMoney(inr(0))).toBe("₹0.00");
  });

  it("drops .00 in compact prices only", () => {
    expect(formatPrice(inr(12_499_000))).toBe("₹1,24,990");
    expect(formatPrice(inr(299_950))).toBe("₹2,999.50");
  });

  it("handles currencies without a minor unit", () => {
    expect(minorDigits("INR")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(formatMoney({ amountMinor: 1500, currency: "JPY" })).toBe("JP¥1,500");
  });

  it("computes savings, rounding down and ignoring non-discounts", () => {
    expect(savingPercent(inr(14_999_000), inr(16_499_000))).toBe(9);
    expect(savingPercent(inr(100), inr(100))).toBe(0);
    expect(savingPercent(inr(100), null)).toBe(0);
    expect(savingPercent(inr(100), { amountMinor: 200, currency: "USD" })).toBe(0);
  });
});
