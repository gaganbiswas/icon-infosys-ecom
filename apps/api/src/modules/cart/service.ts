/**
 * Carts (§5.5): guest carts linked to an opaque cookie, user carts linked to the account, merged
 * on the first cart request after signing in. Lines hold a variant and a quantity only: prices,
 * totals and availability are recomputed from the database on every response.
 *
 * Quantity caps: MAX_LINE_QUANTITY, the variant's per-order maximum, and the stock on hand
 * (re-checked at checkout, §5.5). Unavailable lines stay in the cart, flagged, until removed.
 */
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "@icon/shared/cart";
import type { CartLine, CartNotice, CartResponse } from "@icon/shared/cart";
import type { Image } from "@icon/shared/catalog";
import { AppError } from "../../lib/errors.ts";
import { imageSources } from "../../lib/images.ts";
import type { ObjectStorage } from "../../lib/storage.ts";
import { generateToken, hashToken } from "../../lib/tokens.ts";
import type { CatalogService } from "../catalog/service.ts";
import type { CartRepo, LineRow, MergeDecision, VariantRow } from "./repo.ts";

/** Guest carts live this long after their last change. */
export const GUEST_CART_TTL_MS = 30 * 24 * 60 * 60_000;

export interface CartOwner {
  /** The signed-in customer, if any. */
  userId: string | null;
  /** The guest cart token from the cookie, if any. */
  guestToken: string | undefined;
}

/** What the route must do with the guest cart cookie after the call. */
export type GuestCookieChange = { set: string } | "clear" | null;

export interface CartResult {
  cart: CartResponse;
  guestCookie: GuestCookieChange;
}

export interface CartServiceDeps {
  repo: CartRepo;
  catalog: Pick<CatalogService, "index">;
  media: Pick<ObjectStorage, "publicUrl">;
  currency: string;
  now?: () => Date;
}

export const unavailable = () =>
  new AppError(404, "PRODUCT_UNAVAILABLE", "This item is no longer available.");
export const outOfStock = () => new AppError(409, "OUT_OF_STOCK", "This item is out of stock.");
const cartFull = () =>
  new AppError(
    409,
    "CART_FULL",
    `Your basket can hold up to ${String(MAX_CART_LINES)} different items. Remove one to add another.`,
  );
const lineNotFound = () => new AppError(404, "NOT_FOUND", "That item is not in your basket.");

/** How many of a variant can be bought now: 0 when it is not for sale or out of stock. */
export function capFor(
  variant: VariantRow,
  visibleCategoryIds: ReadonlySet<string>,
  currency: string,
): number {
  const product = variant.product;
  const sellable =
    variant.isActive &&
    variant.deletedAt === null &&
    variant.currency === currency &&
    product.status === "PUBLISHED" &&
    product.deletedAt === null &&
    visibleCategoryIds.has(product.categoryId);
  if (!sellable) return 0;
  return Math.max(
    0,
    Math.min(MAX_LINE_QUANTITY, variant.maxPerOrder ?? MAX_LINE_QUANTITY, variant.stock),
  );
}

const cappedMessage = (cap: number) =>
  `You can buy up to ${String(cap)} of this item, so your basket has ${String(cap)}.`;

/**
 * Guest lines join the user's: quantities add up and are capped; lines that cannot be bought,
 * or that would not fit, are dropped. Returns the quantities to write and what to tell the user.
 */
export function decideMerge(
  guest: readonly LineRow[],
  user: readonly LineRow[],
  cap: (variant: VariantRow) => number,
): MergeDecision & { notices: CartNotice[] } {
  const current = new Map(user.map((line) => [line.variantId, line.quantity]));
  const quantities = new Map<string, number>();
  const notices: CartNotice[] = [];
  let merged = 0;
  for (const line of guest) {
    const name = line.variant.product.name;
    const limit = cap(line.variant);
    const existing = current.get(line.variantId);
    if (limit === 0) {
      notices.push({
        code: "MERGED_ITEM_DROPPED",
        message: `${name} is no longer available, so we removed it.`,
        variantId: line.variantId,
      });
      continue;
    }
    if (existing === undefined && current.size >= MAX_CART_LINES) {
      notices.push({
        code: "MERGED_ITEM_DROPPED",
        message: `Your basket is full, so ${name} was not added.`,
        variantId: line.variantId,
      });
      continue;
    }
    const wanted = (existing ?? 0) + line.quantity;
    const final = Math.min(wanted, limit);
    if (final < wanted) {
      notices.push({
        code: "MERGED_QUANTITY_CAPPED",
        message: `You can buy up to ${String(limit)} of ${name}, so we adjusted the quantity.`,
        variantId: line.variantId,
      });
    }
    current.set(line.variantId, final);
    quantities.set(line.variantId, final);
    merged += 1;
  }
  if (merged > 0) {
    notices.unshift({
      code: "MERGED",
      message: "We added the items you chose before signing in to your basket.",
      variantId: null,
    });
  }
  return { quantities, notices };
}

export function createCartService({
  repo,
  catalog,
  media,
  currency,
  now = () => new Date(),
}: CartServiceDeps) {
  async function visibleCategories(): Promise<Set<string>> {
    return new Set((await catalog.index()).visibleCategoryIds());
  }

  function image(variant: VariantRow): Image | null {
    const row = variant.images[0] ?? variant.product.images[0];
    if (row?.width == null || row.height === null) return null;
    return {
      ...imageSources(media, { storageKey: row.storageKey, width: row.width, height: row.height }),
      alt: row.altText,
    };
  }

  function view(
    lines: readonly LineRow[],
    visible: ReadonlySet<string>,
    notices: CartNotice[],
  ): CartResponse {
    let subtotal = 0;
    let itemCount = 0;
    const items = lines.map((line): CartLine => {
      const { variant } = line;
      const maxQuantity = capFor(variant, visible, currency);
      const status =
        maxQuantity === 0 ? "UNAVAILABLE" : line.quantity > maxQuantity ? "LIMITED" : "AVAILABLE";
      if (status !== "UNAVAILABLE") {
        const buyable = Math.min(line.quantity, maxQuantity);
        itemCount += buyable;
        subtotal += buyable * variant.priceMinor;
      }
      const compareAt = variant.compareAtPriceMinor;
      return {
        variantId: variant.id,
        productId: variant.product.id,
        slug: variant.product.slug,
        productName: variant.product.name,
        variantName: variant.name,
        sku: variant.sku,
        type: variant.product.type,
        image: image(variant),
        unitPrice: { amountMinor: variant.priceMinor, currency },
        compareAtPrice:
          compareAt !== null && compareAt > variant.priceMinor
            ? { amountMinor: compareAt, currency }
            : null,
        quantity: line.quantity,
        maxQuantity,
        lineTotal: { amountMinor: variant.priceMinor * line.quantity, currency },
        status,
      };
    });
    return { items, itemCount, subtotal: { amountMinor: subtotal, currency }, notices };
  }

  /** Out of stock if it would be buyable with stock; otherwise no longer for sale. */
  function notBuyable(variant: VariantRow | null, visible: ReadonlySet<string>): AppError {
    return variant !== null && capFor({ ...variant, stock: 1 }, visible, currency) > 0
      ? outOfStock()
      : unavailable();
  }

  interface Resolved {
    cartId: string | null;
    guestCookie: GuestCookieChange;
    notices: CartNotice[];
  }

  /** Finds (or, with `create`, makes) the caller's cart, merging a guest cart into a user's. */
  async function resolve(
    owner: CartOwner,
    create: boolean,
    visible: ReadonlySet<string>,
  ): Promise<Resolved> {
    const guestHash = owner.guestToken === undefined ? undefined : hashToken(owner.guestToken);
    if (owner.userId !== null) {
      const notices: CartNotice[] = [];
      let guestCookie: GuestCookieChange = null;
      if (guestHash !== undefined) {
        guestCookie = "clear";
        let mergeNotices: CartNotice[] = [];
        await repo.mergeGuestInto(guestHash, owner.userId, (guest, user) => {
          const decision = decideMerge(guest, user, (variant) =>
            capFor(variant, visible, currency),
          );
          mergeNotices = decision.notices;
          return decision;
        });
        notices.push(...mergeNotices);
      }
      const cartId = create
        ? await repo.ensureForUser(owner.userId)
        : await repo.findForUser(owner.userId);
      return { cartId, guestCookie, notices };
    }
    const at = now();
    const expiresAt = new Date(at.getTime() + GUEST_CART_TTL_MS);
    if (guestHash !== undefined) {
      const cartId = await repo.findGuest(guestHash, at);
      if (cartId !== null) {
        if (create) await repo.extendGuest(cartId, expiresAt);
        return { cartId, guestCookie: null, notices: [] };
      }
    }
    if (!create) {
      return { cartId: null, guestCookie: guestHash === undefined ? null : "clear", notices: [] };
    }
    const token = generateToken();
    const cartId = await repo.createGuest(hashToken(token), expiresAt);
    return { cartId, guestCookie: { set: token }, notices: [] };
  }

  async function respond(
    resolved: Resolved,
    visible: ReadonlySet<string>,
    extra: CartNotice[] = [],
  ): Promise<CartResult> {
    const lines = resolved.cartId === null ? [] : await repo.lines(resolved.cartId);
    return {
      cart: view(lines, visible, [...resolved.notices, ...extra]),
      guestCookie: resolved.guestCookie,
    };
  }

  return {
    async get(owner: CartOwner): Promise<CartResult> {
      const visible = await visibleCategories();
      return respond(await resolve(owner, false, visible), visible);
    },

    async add(owner: CartOwner, variantId: string, quantity: number): Promise<CartResult> {
      const visible = await visibleCategories();
      const variant = await repo.variant(variantId);
      if (!variant) throw unavailable();
      const cap = capFor(variant, visible, currency);
      if (cap === 0) throw notBuyable(variant, visible);
      const resolved = await resolve(owner, true, visible);
      if (resolved.cartId === null) throw unavailable();
      const result = await repo.addToLine(
        resolved.cartId,
        variantId,
        quantity,
        cap,
        MAX_CART_LINES,
      );
      if (result === "FULL") throw cartFull();
      // A parallel sign-in merged this guest cart away; the caller can simply retry.
      if (result === "GONE")
        throw new AppError(409, "CART_CHANGED", "Your basket changed. Please try again.");
      const notices: CartNotice[] =
        result.quantity < result.wanted
          ? [{ code: "QUANTITY_CAPPED", message: cappedMessage(cap), variantId }]
          : [];
      return respond(resolved, visible, notices);
    },

    async set(owner: CartOwner, variantId: string, quantity: number): Promise<CartResult> {
      const visible = await visibleCategories();
      const resolved = await resolve(owner, false, visible);
      if (resolved.cartId === null) throw lineNotFound();
      const variant = await repo.variant(variantId);
      const cap = variant ? capFor(variant, visible, currency) : 0;
      if (cap === 0) throw notBuyable(variant, visible);
      const final = Math.min(quantity, cap);
      if (!(await repo.setLine(resolved.cartId, variantId, final))) throw lineNotFound();
      const notices: CartNotice[] =
        final < quantity
          ? [{ code: "QUANTITY_CAPPED", message: cappedMessage(cap), variantId }]
          : [];
      return respond(resolved, visible, notices);
    },

    async remove(owner: CartOwner, variantId: string): Promise<CartResult> {
      const visible = await visibleCategories();
      const resolved = await resolve(owner, false, visible);
      if (resolved.cartId === null || !(await repo.removeLine(resolved.cartId, variantId))) {
        throw lineNotFound();
      }
      return respond(resolved, visible);
    },
  };
}

export type CartService = ReturnType<typeof createCartService>;
