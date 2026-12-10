/**
 * Wishlists (§5.5) for signed-in customers, with "email me when it is back in stock" (the email
 * itself is sent by the notifications module). Items stay listed, flagged, when a product stops
 * being sold, so customers can see what happened to it.
 */
import { MAX_WISHLIST_ITEMS } from "@icon/shared/cart";
import type { WishlistItem, WishlistResponse } from "@icon/shared/cart";
import type { Image } from "@icon/shared/catalog";
import { AppError } from "../../lib/errors.ts";
import { imageSources } from "../../lib/images.ts";
import type { ObjectStorage } from "../../lib/storage.ts";
import { capFor, unavailable } from "../cart/service.ts";
import type { CatalogService } from "../catalog/service.ts";
import type { WishlistRepo, WishlistVariantRow } from "./repo.ts";

export interface WishlistServiceDeps {
  repo: WishlistRepo;
  catalog: Pick<CatalogService, "index">;
  media: Pick<ObjectStorage, "publicUrl">;
  currency: string;
}

const wishlistFull = () =>
  new AppError(
    409,
    "WISHLIST_FULL",
    `Your wishlist can hold up to ${String(MAX_WISHLIST_ITEMS)} items. Remove one to add another.`,
  );

export function createWishlistService({ repo, catalog, media, currency }: WishlistServiceDeps) {
  const visibleCategories = async () => new Set((await catalog.index()).visibleCategoryIds());

  function image(variant: WishlistVariantRow): Image | null {
    const row = variant.images[0] ?? variant.product.images[0];
    if (row?.width == null || row.height === null) return null;
    return {
      ...imageSources(media, { storageKey: row.storageKey, width: row.width, height: row.height }),
      alt: row.altText,
    };
  }

  async function list(userId: string): Promise<WishlistResponse> {
    const visible = await visibleCategories();
    const rows = await repo.items(userId);
    return {
      items: rows.map((row): WishlistItem => {
        const { variant } = row;
        const forSale = capFor({ ...variant, stock: 1 }, visible, currency) > 0;
        const compareAt = variant.compareAtPriceMinor;
        return {
          variantId: variant.id,
          productId: variant.product.id,
          slug: variant.product.slug,
          productName: variant.product.name,
          variantName: variant.name,
          image: image(variant),
          price: { amountMinor: variant.priceMinor, currency },
          compareAtPrice:
            compareAt !== null && compareAt > variant.priceMinor
              ? { amountMinor: compareAt, currency }
              : null,
          available: forSale,
          inStock: forSale && variant.stock > 0,
          notifyWhenInStock: row.notifyWhenInStock,
          addedAt: row.createdAt.toISOString(),
        };
      }),
    };
  }

  return {
    list,

    async put(
      userId: string,
      variantId: string,
      notifyWhenInStock: boolean,
    ): Promise<WishlistResponse> {
      const visible = await visibleCategories();
      const variant = await repo.variant(variantId);
      if (!variant || capFor({ ...variant, stock: 1 }, visible, currency) === 0)
        throw unavailable();
      if ((await repo.put(userId, variantId, notifyWhenInStock, MAX_WISHLIST_ITEMS)) === "FULL") {
        throw wishlistFull();
      }
      return list(userId);
    },

    async remove(userId: string, variantId: string): Promise<WishlistResponse> {
      if (!(await repo.remove(userId, variantId))) {
        throw new AppError(404, "NOT_FOUND", "That item is not in your wishlist.");
      }
      return list(userId);
    },
  };
}

export type WishlistService = ReturnType<typeof createWishlistService>;
