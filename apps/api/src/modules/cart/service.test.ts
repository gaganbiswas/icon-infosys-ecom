import { MAX_CART_LINES } from "@icon/shared/cart";
import { describe, expect, it } from "vitest";
import type { LineRow, VariantRow } from "./repo.ts";
import { capFor, decideMerge } from "./service.ts";

const CATEGORY = "0190c3a0-0000-7000-8000-00000000c001";

function variant(
  id: string,
  overrides: Partial<VariantRow> = {},
  product: Partial<VariantRow["product"]> = {},
): VariantRow {
  return {
    id,
    sku: id,
    name: id,
    priceMinor: 1_000,
    compareAtPriceMinor: null,
    currency: "INR",
    stock: 10,
    maxPerOrder: null,
    isActive: true,
    deletedAt: null,
    images: [],
    ...overrides,
    product: {
      id: `p-${id}`,
      slug: id,
      name: `Product ${id}`,
      type: "PHYSICAL",
      status: "PUBLISHED",
      deletedAt: null,
      categoryId: CATEGORY,
      images: [],
      ...product,
    },
  };
}
const line = (v: VariantRow, quantity: number): LineRow => ({
  variantId: v.id,
  quantity,
  variant: v,
});
const visible = new Set([CATEGORY]);

describe("capFor", () => {
  it("is the lowest of the line limit, the per-order maximum and the stock", () => {
    expect(capFor(variant("a"), visible, "INR")).toBe(10);
    expect(capFor(variant("a", { stock: 100 }), visible, "INR")).toBe(20);
    expect(capFor(variant("a", { maxPerOrder: 2 }), visible, "INR")).toBe(2);
    expect(capFor(variant("a", { stock: 0 }), visible, "INR")).toBe(0);
  });

  it("is 0 for anything not for sale", () => {
    expect(capFor(variant("a", { isActive: false }), visible, "INR")).toBe(0);
    expect(capFor(variant("a", { deletedAt: new Date() }), visible, "INR")).toBe(0);
    expect(capFor(variant("a", { currency: "EUR" }), visible, "INR")).toBe(0);
    expect(capFor(variant("a", {}, { status: "ARCHIVED" }), visible, "INR")).toBe(0);
    expect(capFor(variant("a", {}, { status: "DRAFT" }), visible, "INR")).toBe(0);
    expect(capFor(variant("a", {}, { deletedAt: new Date() }), visible, "INR")).toBe(0);
    expect(capFor(variant("a"), new Set(), "INR")).toBe(0);
  });
});

describe("decideMerge", () => {
  const cap = (v: VariantRow) => capFor(v, visible, "INR");

  it("adds guest quantities to the user's and caps them", () => {
    const a = variant("a", { stock: 5 });
    const b = variant("b");
    const result = decideMerge([line(a, 4), line(b, 1)], [line(a, 3)], cap);
    expect(Object.fromEntries(result.quantities)).toEqual({ a: 5, b: 1 });
    expect(result.notices.map((n) => n.code)).toEqual(["MERGED", "MERGED_QUANTITY_CAPPED"]);
  });

  it("drops lines that cannot be bought, without a merged notice if nothing merged", () => {
    const gone = variant("gone", {}, { status: "ARCHIVED" });
    const result = decideMerge([line(gone, 1)], [], cap);
    expect(result.quantities.size).toBe(0);
    expect(result.notices).toEqual([
      {
        code: "MERGED_ITEM_DROPPED",
        message: "Product gone is no longer available, so we removed it.",
        variantId: "gone",
      },
    ]);
  });

  it("does not grow the cart past MAX_CART_LINES", () => {
    const user = Array.from({ length: MAX_CART_LINES }, (_, i) =>
      line(variant(`u${String(i)}`), 1),
    );
    const extra = variant("extra");
    const existing = variant("u0");
    const result = decideMerge([line(extra, 1), line(existing, 1)], user, cap);
    expect(Object.fromEntries(result.quantities)).toEqual({ u0: 2 });
    expect(result.notices.map((n) => n.message)).toContain(
      "Your basket is full, so Product extra was not added.",
    );
  });

  it("does nothing for an empty guest cart", () => {
    expect(decideMerge([], [line(variant("a"), 1)], cap)).toEqual({
      quantities: new Map(),
      notices: [],
    });
  });
});
