/** The only layer of the wishlist module that touches Prisma (§3). */
import { Prisma } from "../../generated/prisma/client.ts";
import type { Database } from "../../plugins/clients.ts";

const SERVABLE_IMAGE = { status: "READY", width: { not: null }, height: { not: null } } as const;
const IMAGE = {
  where: SERVABLE_IMAGE,
  orderBy: [{ position: "asc" }, { id: "asc" }],
  take: 1,
  select: { storageKey: true, altText: true, width: true, height: true },
} satisfies Prisma.ProductImageFindManyArgs;

export const WISHLIST_VARIANT_SELECT = {
  id: true,
  sku: true,
  name: true,
  priceMinor: true,
  compareAtPriceMinor: true,
  currency: true,
  stock: true,
  maxPerOrder: true,
  isActive: true,
  deletedAt: true,
  images: IMAGE,
  product: {
    select: {
      id: true,
      slug: true,
      name: true,
      type: true,
      status: true,
      deletedAt: true,
      categoryId: true,
      images: IMAGE,
    },
  },
} satisfies Prisma.ProductVariantSelect;

export type WishlistVariantRow = Prisma.ProductVariantGetPayload<{
  select: typeof WISHLIST_VARIANT_SELECT;
}>;

export interface WishlistRow {
  variantId: string;
  notifyWhenInStock: boolean;
  createdAt: Date;
  variant: WishlistVariantRow;
}

export function createWishlistRepo(db: Database) {
  return {
    items(userId: string): Promise<WishlistRow[]> {
      return db.wishlistItem.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          variantId: true,
          notifyWhenInStock: true,
          createdAt: true,
          variant: { select: WISHLIST_VARIANT_SELECT },
        },
      });
    },

    variant(variantId: string): Promise<WishlistVariantRow | null> {
      return db.productVariant.findUnique({
        where: { id: variantId },
        select: WISHLIST_VARIANT_SELECT,
      });
    },

    /**
     * Adds or updates an item. "FULL" when the list already holds `maxItems` other items. The
     * user row is locked so parallel adds cannot pass the limit.
     */
    async put(
      userId: string,
      variantId: string,
      notifyWhenInStock: boolean,
      maxItems: number,
    ): Promise<"OK" | "FULL"> {
      return db.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`);
        const existing = await tx.wishlistItem.findUnique({
          where: { userId_variantId: { userId, variantId } },
          select: { notifyWhenInStock: true },
        });
        if (!existing && (await tx.wishlistItem.count({ where: { userId } })) >= maxItems) {
          return "FULL";
        }
        await tx.wishlistItem.upsert({
          where: { userId_variantId: { userId, variantId } },
          create: { userId, variantId, notifyWhenInStock },
          update: {
            notifyWhenInStock,
            // Asking again re-arms the alert.
            ...(notifyWhenInStock && !existing?.notifyWhenInStock ? { notifiedAt: null } : {}),
          },
        });
        return "OK";
      });
    },

    async remove(userId: string, variantId: string): Promise<boolean> {
      const result = await db.wishlistItem.deleteMany({ where: { userId, variantId } });
      return result.count === 1;
    },
  };
}

export type WishlistRepo = ReturnType<typeof createWishlistRepo>;
