/**
 * Storefront catalogue (§5.3): category tree, brands, product cards, product detail and
 * comparison. Hot reads are cached in Redis (§9); stock is always read live.
 */
import {
  COMPARE_MAX,
  RELATED_LIMIT,
  brandListResponseSchema,
  productDetailSchema,
} from "@icon/shared/catalog";
import type {
  BrandListResponse,
  CategoryResponse,
  CompareResponse,
  Image,
  ProductCard,
  ProductDetail,
} from "@icon/shared/catalog";
import type { JsonCache } from "../../lib/cache.ts";
import { AppError } from "../../lib/errors.ts";
import { imageSources } from "../../lib/images.ts";
import type { ObjectStorage } from "../../lib/storage.ts";
import type { CardRow, CatalogRepo } from "./repo.ts";
import {
  CatalogIndex,
  catalogSnapshotSchema,
  formatSpecValue,
  isSpecValue,
  specEntries,
} from "./snapshot.ts";
import type { AttributeRow } from "./snapshot.ts";

/** How long cached catalogue reads may be served before reloading (admin writes clear them). */
export const CATALOG_TTL_SECONDS = 300;

export const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

interface ImageRow {
  storageKey: string;
  altText: string;
  width: number | null;
  height: number | null;
}

interface PricedVariant {
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
}

export function rating(total: number, count: number): ProductCard["rating"] {
  return { average: count > 0 ? Math.round((total / count) * 10) / 10 : null, count };
}

/** The cheapest variant's price, its "was" price, and whether other variants cost more. */
export function priceSummary(variants: readonly PricedVariant[]) {
  const cheapest = variants.reduce<PricedVariant | undefined>(
    (best, v) => (best === undefined || v.priceMinor < best.priceMinor ? v : best),
    undefined,
  );
  if (!cheapest) return undefined;
  const compareAt = cheapest.compareAtPriceMinor;
  return {
    price: { amountMinor: cheapest.priceMinor, currency: cheapest.currency },
    compareAtPrice:
      compareAt !== null && compareAt > cheapest.priceMinor
        ? { amountMinor: compareAt, currency: cheapest.currency }
        : null,
    hasPriceRange: variants.some((v) => v.priceMinor !== cheapest.priceMinor),
  };
}

export function stockStatus(
  stock: number,
  lowStockThreshold: number,
): ProductDetail["variants"][number]["stock"] {
  if (stock <= 0) return { status: "OUT_OF_STOCK", quantity: null };
  if (stock <= lowStockThreshold) return { status: "LOW_STOCK", quantity: stock };
  return { status: "IN_STOCK", quantity: null };
}

export interface CatalogServiceDeps {
  repo: CatalogRepo;
  cache: JsonCache;
  media: Pick<ObjectStorage, "publicUrl">;
}

export function createCatalogService({ repo, cache, media }: CatalogServiceDeps) {
  function image(row: ImageRow): Image | null {
    if (row.width === null || row.height === null) return null;
    return {
      ...imageSources(media, { storageKey: row.storageKey, width: row.width, height: row.height }),
      alt: row.altText,
    };
  }

  function card(row: CardRow): ProductCard | undefined {
    const price = priceSummary(row.variants);
    if (!price) return undefined;
    const first = row.images[0];
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      type: row.type,
      brand: row.brand,
      image: first ? image(first) : null,
      ...price,
      inStock: row.variants.some((v) => v.stock > 0),
      rating: rating(row.ratingTotal, row.ratingCount),
    };
  }

  async function index(): Promise<CatalogIndex> {
    const snapshot = await cache.getOrLoad(
      "snapshot",
      CATALOG_TTL_SECONDS,
      catalogSnapshotSchema,
      () => repo.loadSnapshot(),
    );
    return new CatalogIndex(snapshot);
  }

  /** Cards for product IDs, in the order given; unknown or hidden products are left out. */
  async function cards(ids: readonly string[], catalog?: CatalogIndex): Promise<ProductCard[]> {
    const visible = (catalog ?? (await index())).visibleCategoryIds();
    const rows = await repo.cards(ids, visible);
    const byId = new Map(rows.map((row) => [row.id, card(row)]));
    return ids.flatMap((id) => {
      const found = byId.get(id);
      return found ? [found] : [];
    });
  }

  async function loadDetail(slug: string, catalog: CatalogIndex): Promise<ProductDetail | null> {
    const row = await repo.detailBySlug(slug, catalog.visibleCategoryIds());
    if (!row) return null;
    const price = priceSummary(row.variants);
    if (!price) return null;
    const attributes = catalog.attributesFor(row.categoryId);
    // The parent's subtree (e.g. all laptops for a gaming laptop), so small categories still
    // have suggestions; products from the same category come first.
    const parentId = catalog.category(row.categoryId)?.parentId ?? null;
    const scope = catalog.subtreeIds(
      parentId !== null && catalog.isVisible(parentId) ? parentId : row.categoryId,
    );
    const relatedIds = await repo.relatedIds(
      { id: row.id, categoryId: row.categoryId, priceMinor: price.price.amountMinor },
      scope,
      RELATED_LIMIT,
    );
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      type: row.type,
      brand: row.brand,
      breadcrumbs: catalog.ancestry(row.categoryId).map(({ slug: s, name }) => ({ slug: s, name })),
      shortDescription: row.shortDescription,
      description: row.description,
      specs: specEntries(row.specs, attributes),
      variants: row.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        name: variant.name,
        options: specEntries(variant.options, attributes),
        price: { amountMinor: variant.priceMinor, currency: variant.currency },
        compareAtPrice:
          variant.compareAtPriceMinor !== null && variant.compareAtPriceMinor > variant.priceMinor
            ? { amountMinor: variant.compareAtPriceMinor, currency: variant.currency }
            : null,
        // Replaced with live stock on every request.
        stock: { status: "OUT_OF_STOCK", quantity: null },
        maxPerOrder: variant.maxPerOrder,
      })),
      images: row.images.flatMap((row) => {
        const built = image(row);
        return built ? [{ ...built, variantId: row.variantId }] : [];
      }),
      rating: rating(row.ratingTotal, row.ratingCount),
      seo: {
        title: row.metaTitle ?? row.name,
        description: row.metaDescription ?? row.shortDescription,
      },
      related: await cards(relatedIds, catalog),
    };
  }

  /** "16 GB / 32 GB": a spec's value on the product, or the distinct values across variants. */
  function compareValue(
    attribute: AttributeRow,
    specs: unknown,
    variants: readonly { options: unknown }[],
  ): string | null {
    const own = (specs as Record<string, unknown> | null)?.[attribute.key];
    if (isSpecValue(own)) return formatSpecValue(own, attribute.unit);
    const values = new Map<string, number | string | boolean>();
    for (const variant of variants) {
      const value = (variant.options as Record<string, unknown> | null)?.[attribute.key];
      if (isSpecValue(value)) values.set(JSON.stringify(value), value);
    }
    if (values.size === 0) return null;
    return [...values.values()]
      .sort((a, b) =>
        typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)),
      )
      .map((value) => formatSpecValue(value, attribute.unit))
      .join(" / ");
  }

  return {
    index,
    cards,

    async categoryTree() {
      return { categories: (await index()).tree() };
    },

    async category(slug: string): Promise<CategoryResponse> {
      const catalog = await index();
      const category = catalog.categoryBySlug(slug);
      if (!category) throw notFound();
      return {
        category: {
          id: category.id,
          slug: category.slug,
          name: category.name,
          description: category.description,
          metaTitle: category.metaTitle,
          metaDescription: category.metaDescription,
        },
        breadcrumbs: catalog.ancestry(category.id).map(({ slug: s, name }) => ({ slug: s, name })),
        children: catalog
          .visibleChildren(category.id)
          .map(({ slug: s, name }) => ({ slug: s, name })),
        filters: catalog
          .attributesFor(category.id)
          .filter((attribute) => attribute.isFilterable)
          .map(({ key, label, type, unit }) => ({ key, label, type, unit })),
      };
    },

    async brands(): Promise<BrandListResponse> {
      return cache.getOrLoad("brands", CATALOG_TTL_SECONDS, brandListResponseSchema, async () => {
        const catalog = await index();
        const counts = await repo.brandProductCounts(catalog.visibleCategoryIds());
        return {
          brands: catalog
            .brands()
            .map((brand) => ({
              slug: brand.slug,
              name: brand.name,
              productCount: counts.get(brand.id) ?? 0,
            }))
            .filter((brand) => brand.productCount > 0),
        };
      });
    },

    /** The ID of a product customers can see, or a 404. */
    async visibleProductId(slug: string): Promise<string> {
      const catalog = await index();
      const id = await repo.visibleProductId(slug, catalog.visibleCategoryIds());
      if (id === null) throw notFound();
      return id;
    },

    async product(slug: string): Promise<ProductDetail> {
      const catalog = await index();
      // Only found products are cached: probing made-up slugs must not fill Redis.
      const detail = await cache.getOrLoad(
        `product:${slug}`,
        CATALOG_TTL_SECONDS,
        productDetailSchema,
        async () => {
          const loaded = await loadDetail(slug, catalog);
          if (!loaded) throw notFound();
          return loaded;
        },
      );
      const live = await repo.stock(detail.id);
      return {
        ...detail,
        // A variant removed since the detail was cached is no longer sellable: leave it out.
        variants: detail.variants.flatMap((variant) => {
          const stock = live.get(variant.id);
          return stock
            ? [{ ...variant, stock: stockStatus(stock.stock, stock.lowStockThreshold) }]
            : [];
        }),
      };
    },

    async compare(ids: readonly string[]): Promise<CompareResponse> {
      const catalog = await index();
      const rows = await repo.compare(ids, catalog.visibleCategoryIds());
      if (rows.length !== ids.length) throw notFound();
      const categoryId = rows[0]?.categoryId;
      if (categoryId === undefined || rows.some((row) => row.categoryId !== categoryId)) {
        throw new AppError(
          400,
          "COMPARE_DIFFERENT_CATEGORIES",
          "Only products from the same category can be compared.",
        );
      }
      const category = catalog.category(categoryId);
      if (!category) throw notFound();
      const attributes = catalog.attributesFor(categoryId).filter((a) => a.isComparable);
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        category: { slug: category.slug, name: category.name },
        attributes: attributes.map(({ key, label }) => ({ key, label })),
        products: ids.slice(0, COMPARE_MAX).flatMap((id) => {
          const row = byId.get(id);
          const summary = row ? card(row) : undefined;
          if (!row || !summary) return [];
          return [
            {
              ...summary,
              specs: Object.fromEntries(
                attributes.map((attribute) => [
                  attribute.key,
                  compareValue(attribute, row.specs, row.variants),
                ]),
              ),
            },
          ];
        }),
      };
    },

    /** Drops every cached catalogue read; for admin writes (M8) and the seed. */
    invalidate: () => cache.invalidateAll(),
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
