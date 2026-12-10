/** The only layer of the catalogue module that touches Prisma (§3). Storefront reads only. */
import { Prisma } from "../../generated/prisma/client.ts";
import type { Database } from "../../plugins/clients.ts";
import type { CatalogSnapshot } from "./snapshot.ts";

/** Sellable variants: active and not deleted. */
const SELLABLE = { isActive: true, deletedAt: null } as const;
/** Only processed images are ever served (§5.9). */
const SERVABLE_IMAGE = { status: "READY", width: { not: null }, height: { not: null } } as const;
const IMAGE_SELECT = {
  storageKey: true,
  altText: true,
  width: true,
  height: true,
  variantId: true,
} as const;

/** Published, not deleted, in a visible category. */
const visibleProduct = (visibleCategoryIds: readonly string[]): Prisma.ProductWhereInput => ({
  status: "PUBLISHED",
  deletedAt: null,
  categoryId: { in: [...visibleCategoryIds] },
});

const CARD_SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  categoryId: true,
  ratingTotal: true,
  ratingCount: true,
  brand: { select: { slug: true, name: true } },
  images: {
    where: SERVABLE_IMAGE,
    orderBy: [{ position: "asc" }, { id: "asc" }],
    take: 1,
    select: IMAGE_SELECT,
  },
  variants: {
    where: SELLABLE,
    select: { priceMinor: true, compareAtPriceMinor: true, currency: true, stock: true },
  },
} satisfies Prisma.ProductSelect;

export type CardRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>;

const DETAIL_SELECT = {
  id: true,
  slug: true,
  name: true,
  type: true,
  categoryId: true,
  shortDescription: true,
  description: true,
  specs: true,
  metaTitle: true,
  metaDescription: true,
  ratingTotal: true,
  ratingCount: true,
  brand: { select: { slug: true, name: true } },
  images: {
    where: SERVABLE_IMAGE,
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: IMAGE_SELECT,
  },
  variants: {
    where: SELLABLE,
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: {
      id: true,
      sku: true,
      name: true,
      options: true,
      priceMinor: true,
      compareAtPriceMinor: true,
      currency: true,
      maxPerOrder: true,
    },
  },
} satisfies Prisma.ProductSelect;

export type DetailRow = Prisma.ProductGetPayload<{ select: typeof DETAIL_SELECT }>;

const COMPARE_SELECT = {
  ...CARD_SELECT,
  specs: true,
  variants: {
    where: SELLABLE,
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: {
      priceMinor: true,
      compareAtPriceMinor: true,
      currency: true,
      stock: true,
      options: true,
    },
  },
} satisfies Prisma.ProductSelect;

export type CompareRow = Prisma.ProductGetPayload<{ select: typeof COMPARE_SELECT }>;

export function createCatalogRepo(db: Database) {
  return {
    async loadSnapshot(): Promise<CatalogSnapshot> {
      const [categories, attributes, brands] = await Promise.all([
        db.category.findMany({
          select: {
            id: true,
            parentId: true,
            name: true,
            slug: true,
            description: true,
            position: true,
            isActive: true,
            metaTitle: true,
            metaDescription: true,
          },
        }),
        db.attributeDefinition.findMany({
          select: {
            categoryId: true,
            key: true,
            label: true,
            type: true,
            unit: true,
            isFilterable: true,
            isComparable: true,
            position: true,
          },
          orderBy: [{ position: "asc" }, { key: "asc" }],
        }),
        db.brand.findMany({ select: { id: true, slug: true, name: true } }),
      ]);
      return { categories, attributes, brands };
    },

    /** Visible products per brand id. */
    async brandProductCounts(visibleCategoryIds: readonly string[]): Promise<Map<string, number>> {
      const groups = await db.product.groupBy({
        by: ["brandId"],
        where: { ...visibleProduct(visibleCategoryIds), variants: { some: SELLABLE } },
        _count: { _all: true },
      });
      return new Map(
        groups.flatMap((group) => (group.brandId ? [[group.brandId, group._count._all]] : [])),
      );
    },

    /** Cards for visible products, in no particular order. */
    cards(ids: readonly string[], visibleCategoryIds: readonly string[]): Promise<CardRow[]> {
      if (ids.length === 0) return Promise.resolve([]);
      return db.product.findMany({
        where: { id: { in: [...ids] }, ...visibleProduct(visibleCategoryIds) },
        select: CARD_SELECT,
      });
    },

    async visibleProductId(
      slug: string,
      visibleCategoryIds: readonly string[],
    ): Promise<string | null> {
      const row = await db.product.findFirst({
        where: { slug, ...visibleProduct(visibleCategoryIds) },
        select: { id: true },
      });
      return row?.id ?? null;
    },

    detailBySlug(slug: string, visibleCategoryIds: readonly string[]): Promise<DetailRow | null> {
      return db.product.findFirst({
        where: { slug, ...visibleProduct(visibleCategoryIds) },
        select: DETAIL_SELECT,
      });
    },

    /** Live stock (never cached) for a product's sellable variants. */
    async stock(
      productId: string,
    ): Promise<Map<string, { stock: number; lowStockThreshold: number }>> {
      const variants = await db.productVariant.findMany({
        where: { productId, ...SELLABLE },
        select: { id: true, stock: true, lowStockThreshold: true },
      });
      return new Map(
        variants.map((v) => [v.id, { stock: v.stock, lowStockThreshold: v.lowStockThreshold }]),
      );
    },

    /**
     * Other visible products for "related": from `scopeIds` (the category's neighbourhood), same
     * category first, then closest in price.
     */
    async relatedIds(
      product: { id: string; categoryId: string; priceMinor: number },
      scopeIds: readonly string[],
      limit: number,
    ): Promise<string[]> {
      if (scopeIds.length === 0) return [];
      const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT p.id
        FROM products p
        JOIN LATERAL (
          SELECT min(v.price_minor) AS min_price FROM product_variants v
          WHERE v.product_id = p.id AND v.is_active AND v.deleted_at IS NULL
        ) price ON price.min_price IS NOT NULL
        WHERE p.category_id = ANY(${[...scopeIds]}::uuid[])
          AND p.id <> ${product.id}::uuid
          AND p.status = 'PUBLISHED' AND p.deleted_at IS NULL
        ORDER BY (p.category_id = ${product.categoryId}::uuid) DESC,
                 abs(price.min_price - ${product.priceMinor}),
                 p.id
        LIMIT ${limit}`);
      return rows.map((row) => row.id);
    },

    compare(ids: readonly string[], visibleCategoryIds: readonly string[]): Promise<CompareRow[]> {
      return db.product.findMany({
        where: { id: { in: [...ids] }, ...visibleProduct(visibleCategoryIds) },
        select: COMPARE_SELECT,
      });
    },
  };
}

export type CatalogRepo = ReturnType<typeof createCatalogRepo>;
