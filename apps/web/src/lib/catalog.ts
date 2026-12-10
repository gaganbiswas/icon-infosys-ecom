/**
 * Catalogue reads for server components, with cache lifetimes and tags (see api.ts). Lifetimes
 * are short because stock and prices change; tags let admin changes refresh pages at once.
 */
import {
  categoryResponseSchema,
  categoryTreeResponseSchema,
  compareResponseSchema,
  productDetailSchema,
  productPageSchema,
  reviewPageSchema,
  searchPageSchema,
} from "@icon/shared/catalog";
import type { CategoryNode } from "@icon/shared/catalog";
import { posterListResponseSchema } from "@icon/shared/content";
import type { Poster, PosterPlacement } from "@icon/shared/content";
import { apiGet, apiGetOrNotFound, query } from "./api";
import type { ListingParams } from "./listing-params";

export const TAGS = {
  categories: "categories",
  category: (slug: string) => `category:${slug}`,
  products: "products",
  product: (slug: string) => `product:${slug}`,
  posters: "posters",
  reviews: (slug: string) => `reviews:${slug}`,
} as const;

export async function getCategoryTree(): Promise<CategoryNode[]> {
  const tree = await apiGet("/v1/catalog/categories", categoryTreeResponseSchema, {
    revalidate: 300,
    tags: [TAGS.categories],
  });
  return tree.categories;
}

export function getCategory(slug: string) {
  return apiGetOrNotFound(
    `/v1/catalog/categories/${encodeURIComponent(slug)}`,
    categoryResponseSchema,
    {
      revalidate: 300,
      tags: [TAGS.categories, TAGS.category(slug)],
    },
  );
}

export function listProducts(params: ListingParams & { category?: string; limit?: number }) {
  return apiGet(`/v1/catalog/products${query(params)}`, productPageSchema, {
    revalidate: 60,
    tags: [TAGS.products],
  });
}

export function searchProducts(params: ListingParams & { q: string }) {
  return apiGet(`/v1/search${query(params)}`, searchPageSchema, {
    revalidate: 60,
    tags: [TAGS.products],
  });
}

export function getProduct(slug: string) {
  return apiGetOrNotFound(`/v1/catalog/products/${encodeURIComponent(slug)}`, productDetailSchema, {
    revalidate: 30,
    tags: [TAGS.products, TAGS.product(slug)],
  });
}

export function getReviews(slug: string) {
  return apiGet(`/v1/catalog/products/${encodeURIComponent(slug)}/reviews`, reviewPageSchema, {
    revalidate: 300,
    tags: [TAGS.reviews(slug)],
  });
}

export function getCompare(ids: readonly string[]) {
  return apiGet(`/v1/catalog/compare${query({ id: ids })}`, compareResponseSchema, {
    revalidate: 60,
    tags: [TAGS.products],
  });
}

/** Posters are decoration: if they cannot be loaded the page still renders without them. */
export async function getPosters(placement: PosterPlacement, category?: string): Promise<Poster[]> {
  try {
    const list = await apiGet(
      `/v1/content/posters${query({ placement, category })}`,
      posterListResponseSchema,
      {
        revalidate: 60,
        tags: [TAGS.posters],
      },
    );
    return list.posters;
  } catch {
    return [];
  }
}
