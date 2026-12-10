/**
 * Cart and wishlist shapes (CLAUDE.md §5.5). Lines carry only a variant and a quantity; every
 * price, total and stock figure in a response is computed by the server from the database.
 */
import { z } from "zod";
import { imageSchema, moneySchema } from "./catalog.ts";

/** Per line, before any lower per-product limit or the stock on hand. */
export const MAX_LINE_QUANTITY = 20;
/** Distinct variants in one cart. */
export const MAX_CART_LINES = 50;
export const MAX_WISHLIST_ITEMS = 200;

const quantitySchema = z.int().min(1).max(MAX_LINE_QUANTITY);

export const addCartItemRequestSchema = z.strictObject({
  variantId: z.uuid(),
  /** Added to any quantity already in the cart, then capped. */
  quantity: quantitySchema.default(1),
});

export const setCartItemRequestSchema = z.strictObject({
  /** The new quantity for the line, capped by stock and limits. Remove a line with DELETE. */
  quantity: quantitySchema,
});

export const variantParamsSchema = z.strictObject({ variantId: z.uuid() });

export type AddCartItemRequest = z.infer<typeof addCartItemRequestSchema>;
export type SetCartItemRequest = z.infer<typeof setCartItemRequestSchema>;

/**
 * AVAILABLE: can be bought as it stands. LIMITED: fewer units can be bought than are in the cart
 * (maxQuantity says how many). UNAVAILABLE: no longer sold or out of stock; not in the subtotal.
 */
export const CART_LINE_STATUSES = ["AVAILABLE", "LIMITED", "UNAVAILABLE"] as const;

export const cartLineSchema = z.object({
  variantId: z.uuid(),
  productId: z.uuid(),
  slug: z.string(),
  productName: z.string(),
  variantName: z.string(),
  sku: z.string(),
  type: z.enum(["PHYSICAL", "DIGITAL"]),
  image: imageSchema.nullable(),
  unitPrice: moneySchema,
  compareAtPrice: moneySchema.nullable(),
  quantity: z.int(),
  /** Most units this line can have now (0 when unavailable). */
  maxQuantity: z.int(),
  lineTotal: moneySchema,
  status: z.enum(CART_LINE_STATUSES),
});

/** Something the server changed or refused, to show once next to the cart. */
export const cartNoticeSchema = z.object({
  code: z.enum(["QUANTITY_CAPPED", "MERGED", "MERGED_ITEM_DROPPED", "MERGED_QUANTITY_CAPPED"]),
  message: z.string(),
  variantId: z.uuid().nullable(),
});

export const cartResponseSchema = z.object({
  items: z.array(cartLineSchema),
  /** Units that can be bought now (AVAILABLE and LIMITED lines, LIMITED counted at their cap). */
  itemCount: z.int(),
  /** Including VAT; shipping and discounts come at checkout. */
  subtotal: moneySchema,
  notices: z.array(cartNoticeSchema),
});

export type CartLine = z.infer<typeof cartLineSchema>;
export type CartNotice = z.infer<typeof cartNoticeSchema>;
export type CartResponse = z.infer<typeof cartResponseSchema>;

export const putWishlistItemRequestSchema = z.strictObject({
  /** Email me when this variant is back in stock. */
  notifyWhenInStock: z.boolean().default(false),
});

export type PutWishlistItemRequest = z.infer<typeof putWishlistItemRequestSchema>;

export const wishlistItemSchema = z.object({
  variantId: z.uuid(),
  productId: z.uuid(),
  slug: z.string(),
  productName: z.string(),
  variantName: z.string(),
  image: imageSchema.nullable(),
  price: moneySchema,
  compareAtPrice: moneySchema.nullable(),
  /** Still sold (published, visible, active). */
  available: z.boolean(),
  inStock: z.boolean(),
  notifyWhenInStock: z.boolean(),
  addedAt: z.iso.datetime(),
});

export const wishlistResponseSchema = z.object({ items: z.array(wishlistItemSchema) });

export type WishlistItem = z.infer<typeof wishlistItemSchema>;
export type WishlistResponse = z.infer<typeof wishlistResponseSchema>;
