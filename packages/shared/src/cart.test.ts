import { describe, expect, it } from "vitest";
import {
  addCartItemRequestSchema,
  putWishlistItemRequestSchema,
  setCartItemRequestSchema,
} from "./cart.ts";

const ID = "0190c3a0-0000-7000-8000-000000000001";

describe("cart requests", () => {
  it("defaults the quantity to 1", () => {
    expect(addCartItemRequestSchema.parse({ variantId: ID })).toEqual({
      variantId: ID,
      quantity: 1,
    });
  });

  it.each([
    { variantId: ID, quantity: 0 },
    { variantId: ID, quantity: 21 },
    { variantId: ID, quantity: 2.5 },
    { variantId: ID, quantity: "2" },
    { variantId: "abc" },
    { variantId: ID, priceMinor: 1 },
  ])("refuses %j", (body) => {
    expect(addCartItemRequestSchema.safeParse(body).success).toBe(false);
  });

  it("sets quantities from 1 to 20 only", () => {
    expect(setCartItemRequestSchema.safeParse({ quantity: 20 }).success).toBe(true);
    expect(setCartItemRequestSchema.safeParse({ quantity: 0 }).success).toBe(false);
  });

  it("defaults wishlist alerts off and refuses unknown fields", () => {
    expect(putWishlistItemRequestSchema.parse({})).toEqual({ notifyWhenInStock: false });
    expect(putWishlistItemRequestSchema.safeParse({ notify: true }).success).toBe(false);
  });
});
