/**
 * Catalogue and search shapes (CLAUDE.md §5.3, §5.4), shared by the API (validation, OpenAPI) and
 * the storefront. Query objects are strict: unknown parameters are rejected.
 *
 * Money is always integer minor units (paise) with a currency code (§5.6); prices include GST.
 */
import { z } from "zod";
import { codePoints, normaliseSearchText } from "./text.ts";

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 100;
export const SEARCH_QUERY_MAX_LENGTH = 100;
export const AUTOCOMPLETE_LIMIT = 8;
export const AUTOCOMPLETE_MIN_LENGTH = 2;
export const COMPARE_MAX = 4;
export const RELATED_LIMIT = 8;
/** Upper bound on repeated filter parameters, so one URL cannot ask for unbounded work. */
const MAX_REPEATED = 30;

// ─── Query parameters ───────────────────────────────────────────────────────────────────────────

/** Lower-case words joined by single hyphens, e.g. gaming-laptops. */
export const slugSchema = z
  .string()
  .max(220)
  .regex(/^[a-z0-9-]+$/, { error: "Invalid slug" })
  .refine((value) => !value.startsWith("-") && !value.endsWith("-") && !value.includes("--"), {
    error: "Invalid slug",
  });

/** A query parameter that may be given once or repeated (?brand=a&brand=b). */
function oneOrMany<T extends z.ZodType<unknown, string>>(item: T) {
  return z
    .union([z.string(), z.array(z.string()).max(MAX_REPEATED)])
    .transform((value) => (Array.isArray(value) ? value : [value]))
    .pipe(z.array(item));
}

/** A non-negative whole number written in digits only ("1e3", " 5" and "-1" are refused). */
const digits = z
  .string()
  .regex(/^\d{1,10}$/, { error: "Must be a whole number" })
  .transform(Number)
  .pipe(z.number().int().min(0).max(2_000_000_000));

/** "key:value", e.g. ram_gb:16 or gpu:NVIDIA GeForce RTX 4070. */
export const specFilterSchema = z
  .string()
  .max(200)
  .regex(/^[a-z][a-z0-9_]{0,63}:.+$/s, { error: "Spec filters look like key:value" })
  .transform((raw) => {
    const at = raw.indexOf(":");
    return { key: raw.slice(0, at), value: normaliseSearchText(raw.slice(at + 1)) };
  });

export type SpecFilter = z.infer<typeof specFilterSchema>;

export const PRODUCT_SORTS = ["relevance", "newest", "price_asc", "price_desc", "rating"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

/** Opaque pagination cursor from a previous page's nextCursor. */
export const cursorSchema = z
  .string()
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/, { error: "Invalid cursor" });

export const searchTextSchema = z
  .string()
  .max(SEARCH_QUERY_MAX_LENGTH * 4)
  .transform(normaliseSearchText)
  .pipe(
    z
      .string()
      .min(1, { error: "Enter something to search for" })
      .refine((value) => codePoints(value) <= SEARCH_QUERY_MAX_LENGTH, {
        error: "Search is too long",
      }),
  );

const listingFields = {
  category: slugSchema.optional(),
  brand: oneOrMany(slugSchema).optional(),
  minPrice: digits.optional(),
  maxPrice: digits.optional(),
  inStock: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  /** Only products with a variant reduced from its "was" price. */
  onSale: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  spec: oneOrMany(specFilterSchema).optional(),
  sort: z.enum(PRODUCT_SORTS).optional(),
  cursor: cursorSchema.optional(),
  limit: digits.pipe(z.number().min(1).max(MAX_PAGE_SIZE)).default(DEFAULT_PAGE_SIZE),
};

const priceRangeIsOrdered = (query: { minPrice?: number; maxPrice?: number }) =>
  query.minPrice === undefined || query.maxPrice === undefined || query.minPrice <= query.maxPrice;
const priceRangeError = { error: "minPrice must not exceed maxPrice", path: ["minPrice"] };

export const productListQuerySchema = z
  .strictObject(listingFields)
  .refine(priceRangeIsOrdered, priceRangeError)
  .refine((query) => query.sort !== "relevance", {
    error: "Relevance sorting needs a search query",
    path: ["sort"],
  });

export const searchQuerySchema = z
  .strictObject({ ...listingFields, q: searchTextSchema })
  .refine(priceRangeIsOrdered, priceRangeError);

export type ProductListQuery = z.infer<typeof productListQuerySchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const autocompleteQuerySchema = z.strictObject({
  q: searchTextSchema.refine((value) => codePoints(value) >= AUTOCOMPLETE_MIN_LENGTH, {
    error: "Type at least 2 characters",
  }),
});

export const compareQuerySchema = z.strictObject({
  id: oneOrMany(z.uuid()).pipe(
    z
      .array(z.string())
      .min(1)
      .max(COMPARE_MAX, { error: `Compare at most ${String(COMPARE_MAX)} products` })
      .refine((ids) => new Set(ids).size === ids.length, { error: "Duplicate products" }),
  ),
});

export const slugParamsSchema = z.strictObject({ slug: slugSchema });

// ─── Responses ──────────────────────────────────────────────────────────────────────────────────

export const moneySchema = z.object({
  amountMinor: z.int(),
  currency: z.string().length(3),
});

export const imageSchema = z.object({
  /** Largest WebP, for browsers without srcset. */
  src: z.string(),
  width: z.int(),
  height: z.int(),
  alt: z.string(),
  srcset: z.object({ avif: z.string(), webp: z.string() }),
});

export const ratingSchema = z.object({
  /** 1–5 to one decimal place; null without reviews. */
  average: z.number().nullable(),
  count: z.int(),
});

export const brandRefSchema = z.object({ slug: z.string(), name: z.string() });

export const productCardSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  type: z.enum(["PHYSICAL", "DIGITAL"]),
  brand: brandRefSchema.nullable(),
  image: imageSchema.nullable(),
  /** The lowest variant price ("from ₹…" when hasPriceRange). */
  price: moneySchema,
  /** The cheapest variant's "was" price, if any. */
  compareAtPrice: moneySchema.nullable(),
  hasPriceRange: z.boolean(),
  inStock: z.boolean(),
  rating: ratingSchema,
});

export const specValueSchema = z.union([z.string(), z.number(), z.boolean()]);

export const facetsSchema = z.object({
  /**
   * Counts for each option are computed with every other filter applied but not the option's own
   * group, so choosing a second brand shows how many results it would add.
   */
  brands: z.array(brandRefSchema.extend({ count: z.int(), selected: z.boolean() })),
  /** Lowest and highest "from" price in the results, ignoring the price filter itself. */
  price: z.object({ min: z.int(), max: z.int(), currency: z.string() }).nullable(),
  inStockCount: z.int(),
  specs: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      unit: z.string().nullable(),
      values: z.array(
        z.object({
          value: specValueSchema,
          label: z.string(),
          count: z.int(),
          selected: z.boolean(),
        }),
      ),
    }),
  ),
});

export const productPageSchema = z.object({
  items: z.array(productCardSchema),
  nextCursor: z.string().nullable(),
  total: z.int(),
  sort: z.enum(PRODUCT_SORTS),
  facets: facetsSchema,
});

export const searchPageSchema = productPageSchema.extend({
  query: z.string(),
  /** True when nothing matched exactly and the results come from typo-tolerant matching. */
  fuzzy: z.boolean(),
  /** Shown when there are no results at all (§15.3): somewhere to go next. */
  suggestedCategories: z.array(z.object({ slug: z.string(), name: z.string() })),
});

export const autocompleteResponseSchema = z.object({
  suggestions: z.array(
    z.object({
      id: z.uuid(),
      slug: z.string(),
      name: z.string(),
      brand: z.string().nullable(),
      image: imageSchema.nullable(),
      price: moneySchema,
    }),
  ),
});

export interface CategoryNode {
  id: string;
  slug: string;
  name: string;
  children: CategoryNode[];
}

export const categoryNodeSchema: z.ZodType<CategoryNode> = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  get children() {
    return z.array(categoryNodeSchema);
  },
});

export const categoryTreeResponseSchema = z.object({ categories: z.array(categoryNodeSchema) });

export const attributeFilterSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["TEXT", "NUMBER", "BOOLEAN", "ENUM"]),
  unit: z.string().nullable(),
});

export const categoryLinkSchema = z.object({ slug: z.string(), name: z.string() });

export const categoryResponseSchema = z.object({
  category: z.object({
    id: z.uuid(),
    slug: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    metaTitle: z.string().nullable(),
    metaDescription: z.string().nullable(),
  }),
  /** From the top level down to and including this category. */
  breadcrumbs: z.array(categoryLinkSchema),
  children: z.array(categoryLinkSchema),
  /** Spec filters offered on this category's listing (its own and inherited attributes). */
  filters: z.array(attributeFilterSchema),
});

export const brandListResponseSchema = z.object({
  brands: z.array(brandRefSchema.extend({ productCount: z.int() })),
});

export const specEntrySchema = z.object({
  key: z.string(),
  label: z.string(),
  value: specValueSchema,
  /** Formatted for people: "16 GB", "Yes". */
  display: z.string(),
});

export const stockSchema = z.object({
  status: z.enum(["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK"]),
  /** Units left, only when stock is low ("Only 3 left"). */
  quantity: z.int().nullable(),
});

export const productDetailSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  type: z.enum(["PHYSICAL", "DIGITAL"]),
  brand: brandRefSchema.nullable(),
  breadcrumbs: z.array(categoryLinkSchema),
  shortDescription: z.string().nullable(),
  description: z.string(),
  specs: z.array(specEntrySchema),
  variants: z.array(
    z.object({
      id: z.uuid(),
      sku: z.string(),
      name: z.string(),
      options: z.array(specEntrySchema),
      price: moneySchema,
      compareAtPrice: moneySchema.nullable(),
      stock: stockSchema,
      maxPerOrder: z.int().nullable(),
    }),
  ),
  images: z.array(imageSchema.extend({ variantId: z.uuid().nullable() })),
  rating: ratingSchema,
  seo: z.object({ title: z.string(), description: z.string().nullable() }),
  related: z.array(productCardSchema),
});

export const compareResponseSchema = z.object({
  category: categoryLinkSchema,
  attributes: z.array(z.object({ key: z.string(), label: z.string() })),
  products: z.array(
    productCardSchema.extend({
      /** Formatted value for each attribute key; null when the product does not have it. */
      specs: z.record(z.string(), z.string().nullable()),
    }),
  ),
});

export type Money = z.infer<typeof moneySchema>;
export type Image = z.infer<typeof imageSchema>;
export type ProductCard = z.infer<typeof productCardSchema>;
export type Facets = z.infer<typeof facetsSchema>;
export type ProductPage = z.infer<typeof productPageSchema>;
export type SearchPage = z.infer<typeof searchPageSchema>;
export type AutocompleteResponse = z.infer<typeof autocompleteResponseSchema>;
export type CategoryResponse = z.infer<typeof categoryResponseSchema>;
export type BrandListResponse = z.infer<typeof brandListResponseSchema>;
export type SpecEntry = z.infer<typeof specEntrySchema>;
export type ProductDetail = z.infer<typeof productDetailSchema>;
export type CompareResponse = z.infer<typeof compareResponseSchema>;
export type SpecValue = z.infer<typeof specValueSchema>;
export type AttributeFilter = z.infer<typeof attributeFilterSchema>;

// ─── Reviews ────────────────────────────────────────────────────────────────────────────────────

export const REVIEW_PAGE_SIZE = 10;

export const reviewListQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: digits.pipe(z.number().min(1).max(50)).default(REVIEW_PAGE_SIZE),
});

export const reviewSchema = z.object({
  id: z.uuid(),
  rating: z.int().min(1).max(5),
  title: z.string(),
  body: z.string(),
  /** First name and initial ("Anne-Marie O."), or "A customer" for deleted accounts. */
  author: z.string(),
  verifiedPurchase: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const reviewPageSchema = z.object({
  /** Approved reviews only. distribution[0] counts 1-star reviews, distribution[4] 5-star. */
  summary: ratingSchema.extend({ distribution: z.array(z.int()).length(5) }),
  items: z.array(reviewSchema),
  nextCursor: z.string().nullable(),
});

export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;
export type Review = z.infer<typeof reviewSchema>;
export type ReviewPage = z.infer<typeof reviewPageSchema>;
