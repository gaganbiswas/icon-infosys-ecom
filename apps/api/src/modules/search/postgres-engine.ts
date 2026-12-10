/**
 * PostgreSQL search (§5.4): weighted full-text search over products.search_vector (maintained by
 * triggers, see the catalog_search migration), pg_trgm for typos and autocomplete, facets with
 * GROUP BY, keyset pagination (never OFFSET). All SQL is built with Prisma.sql: every value is a
 * bound parameter.
 */
import type { ProductSort, SpecValue } from "@icon/shared/catalog";
import { Prisma } from "../../generated/prisma/client.ts";
import type { Database } from "../../plugins/clients.ts";
import type {
  CursorPosition,
  FindParams,
  FindResult,
  ProductSearchEngine,
  SpecFilterValues,
} from "./engine.ts";

/** How alike a query and a product name must be for typo-tolerant matches (pg_trgm, 0–1). */
export const FUZZY_THRESHOLD = 0.4;
/** Most values listed per spec facet. */
const FACET_VALUE_LIMIT = 50;

const tsQuery = (text: string) =>
  Prisma.sql`(websearch_to_tsquery('english', ${text}) || websearch_to_tsquery('simple', ${text}))`;

/** "gam lap" → "gam:* & lap:*": prefix matching for search-as-you-type. Letters and digits only. */
export function prefixQuery(text: string): string | null {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length === 0 ? null : words.map((word) => `${word}:*`).join(" & ");
}

/** Escapes LIKE wildcards so user input matches literally (used with ESCAPE '\'). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function baseQuery(params: FindParams): Prisma.Sql {
  const text = params.text;
  let rank = Prisma.sql`0::float8`;
  let match = Prisma.empty;
  if (text !== undefined && params.textMode === "fuzzy") {
    rank = Prisma.sql`word_similarity(${text}, p.name)::float8`;
    match = Prisma.sql`AND word_similarity(${text}, p.name) >= ${FUZZY_THRESHOLD}`;
  } else if (text !== undefined) {
    rank = Prisma.sql`ts_rank_cd(p.search_vector, ${tsQuery(text)})::float8`;
    match = Prisma.sql`AND p.search_vector @@ ${tsQuery(text)}`;
  }
  return Prisma.sql`
    WITH base AS (
      SELECT
        p.id,
        p.brand_id,
        p.specs,
        p.rating_total,
        p.rating_count,
        coalesce(p.published_at, p.created_at) AS listed_at,
        v.min_price,
        v.in_stock,
        v.on_sale,
        v.options,
        ${rank} AS rank
      FROM products p
      JOIN LATERAL (
        SELECT
          min(pv.price_minor) AS min_price,
          bool_or(pv.stock > 0) AS in_stock,
          bool_or(pv.compare_at_price_minor > pv.price_minor) AS on_sale,
          jsonb_agg(pv.options) AS options
        FROM product_variants pv
        WHERE pv.product_id = p.id AND pv.is_active AND pv.deleted_at IS NULL
      ) v ON v.min_price IS NOT NULL
      WHERE p.status = 'PUBLISHED'
        AND p.deleted_at IS NULL
        AND p.category_id = ANY(${[...params.categoryIds]}::uuid[])
        ${match}
    )`;
}

type FilterGroup = "brand" | "price" | "stock" | "sale" | `spec:${string}`;

function specCondition(filter: SpecFilterValues): Prisma.Sql {
  // Containment, so a value matches whether it sits in the product's specs or in a variant's options.
  const alternatives = filter.values.map((value) => {
    const pair = JSON.stringify({ [filter.key]: value });
    return Prisma.sql`(b.specs @> ${pair}::jsonb OR b.options @> ${`[${pair}]`}::jsonb)`;
  });
  return Prisma.sql`(${Prisma.join(alternatives, " OR ")})`;
}

/** Filters by group, so each facet can be counted without its own group (disjunctive facets). */
function filterGroups(params: FindParams): Map<FilterGroup, Prisma.Sql> {
  const groups = new Map<FilterGroup, Prisma.Sql>();
  if (params.brandIds && params.brandIds.length > 0) {
    groups.set("brand", Prisma.sql`b.brand_id = ANY(${[...params.brandIds]}::uuid[])`);
  }
  const price: Prisma.Sql[] = [];
  if (params.minPrice !== undefined) price.push(Prisma.sql`b.min_price >= ${params.minPrice}`);
  if (params.maxPrice !== undefined) price.push(Prisma.sql`b.min_price <= ${params.maxPrice}`);
  if (price.length > 0) groups.set("price", Prisma.join(price, " AND "));
  if (params.inStock === true) groups.set("stock", Prisma.sql`b.in_stock`);
  if (params.onSale === true) groups.set("sale", Prisma.sql`b.on_sale`);
  for (const filter of params.specs) {
    if (filter.values.length > 0) groups.set(`spec:${filter.key}`, specCondition(filter));
  }
  return groups;
}

function whereAll(groups: Map<FilterGroup, Prisma.Sql>, except?: FilterGroup): Prisma.Sql {
  const conditions = [...groups].filter(([group]) => group !== except).map(([, sql]) => sql);
  return conditions.length === 0 ? Prisma.sql`TRUE` : Prisma.join(conditions, " AND ");
}

interface SortPlan {
  key: Prisma.Sql;
  descending: boolean;
  cast: Prisma.Sql;
}

function sortPlan(sort: ProductSort): SortPlan {
  switch (sort) {
    case "relevance":
      return { key: Prisma.sql`b.rank`, descending: true, cast: Prisma.sql`float8` };
    case "newest":
      return { key: Prisma.sql`b.listed_at`, descending: true, cast: Prisma.sql`timestamptz` };
    case "price_asc":
      return { key: Prisma.sql`b.min_price`, descending: false, cast: Prisma.sql`int` };
    case "price_desc":
      return { key: Prisma.sql`b.min_price`, descending: true, cast: Prisma.sql`int` };
    case "rating":
      return {
        key: Prisma.sql`CASE WHEN b.rating_count > 0 THEN b.rating_total::float8 / b.rating_count ELSE -1 END`,
        descending: true,
        cast: Prisma.sql`float8`,
      };
  }
}

interface PageRow {
  id: string;
  k: number | string | Date;
}

interface FacetRow {
  total: number;
  brands: { brandId: string; count: number }[];
  price: { min: number | null; max: number | null };
  in_stock: number;
  specs: { key: string; value: unknown; count: number }[];
}

function isFacetValue(value: unknown): value is SpecValue {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function compareValues(a: SpecValue, b: SpecValue): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en-IN", { numeric: true });
}

export function postgresSearchEngine(db: Database): ProductSearchEngine {
  return {
    async find(params) {
      const base = baseQuery(params);
      const groups = filterGroups(params);
      const plan = sortPlan(params.sort);
      const direction = plan.descending ? Prisma.sql`DESC` : Prisma.sql`ASC`;
      const after: CursorPosition | undefined = params.after;
      const seek = after
        ? Prisma.sql`WHERE (s.k, s.id) ${plan.descending ? Prisma.sql`<` : Prisma.sql`>`} (${after.key}::${plan.cast}, ${after.id}::uuid)`
        : Prisma.empty;

      const pageQuery = Prisma.sql`${base}
        SELECT s.id, s.k FROM (
          SELECT b.id, ${plan.key} AS k FROM base b WHERE ${whereAll(groups)}
        ) s
        ${seek}
        ORDER BY s.k ${direction}, s.id ${direction}
        LIMIT ${params.limit + 1}`;

      const specFacets = params.facetKeys.map(
        (key) => Prisma.sql`
          SELECT ${key}::text AS key, vals.value, count(DISTINCT b.id)::int AS count
          FROM base b
          CROSS JOIN LATERAL (
            SELECT b.specs -> ${key}::text AS value
            UNION
            SELECT o -> ${key}::text FROM jsonb_array_elements(b.options) AS o
          ) vals
          WHERE vals.value IS NOT NULL
            AND jsonb_typeof(vals.value) IN ('string', 'number', 'boolean')
            AND ${whereAll(groups, `spec:${key}`)}
          GROUP BY vals.value`,
      );
      const specsSql =
        specFacets.length === 0
          ? Prisma.sql`'[]'::json`
          : Prisma.sql`(SELECT coalesce(json_agg(json_build_object('key', f.key, 'value', f.value, 'count', f.count)), '[]'::json)
              FROM (${Prisma.join(specFacets, " UNION ALL ")}) f)`;

      const facetQuery = Prisma.sql`${base}
        SELECT
          (SELECT count(*)::int FROM base b WHERE ${whereAll(groups)}) AS total,
          (SELECT coalesce(json_agg(json_build_object('brandId', x.brand_id, 'count', x.count)), '[]'::json)
             FROM (SELECT b.brand_id, count(*)::int AS count FROM base b
                   WHERE b.brand_id IS NOT NULL AND ${whereAll(groups, "brand")}
                   GROUP BY b.brand_id) x) AS brands,
          (SELECT json_build_object('min', min(b.min_price), 'max', max(b.min_price))
             FROM base b WHERE ${whereAll(groups, "price")}) AS price,
          (SELECT count(*)::int FROM base b WHERE b.in_stock AND ${whereAll(groups, "stock")}) AS in_stock,
          ${specsSql} AS specs`;

      const [rows, facetRows] = await Promise.all([
        db.$queryRaw<PageRow[]>(pageQuery),
        db.$queryRaw<FacetRow[]>(facetQuery),
      ]);

      const page = rows.slice(0, params.limit);
      const last = page.at(-1);
      const next =
        rows.length > params.limit && last
          ? { key: last.k instanceof Date ? last.k.toISOString() : last.k, id: last.id }
          : null;

      const facet = facetRows[0];
      const specValues = new Map<string, { value: SpecValue; count: number }[]>();
      for (const row of facet?.specs ?? []) {
        if (!isFacetValue(row.value)) continue;
        const list = specValues.get(row.key) ?? [];
        list.push({ value: row.value, count: row.count });
        specValues.set(row.key, list);
      }
      return {
        ids: page.map((row) => row.id),
        next,
        total: facet?.total ?? 0,
        facets: {
          brands: facet?.brands ?? [],
          price:
            facet?.price.min != null && facet.price.max != null
              ? { min: facet.price.min, max: facet.price.max }
              : null,
          inStockCount: facet?.in_stock ?? 0,
          specs: params.facetKeys.map((key) => ({
            key,
            values: (specValues.get(key) ?? [])
              .sort((a, b) => compareValues(a.value, b.value))
              .slice(0, FACET_VALUE_LIMIT),
          })),
        },
      } satisfies FindResult;
    },

    async suggest(text, categoryIds, limit) {
      const prefix = prefixQuery(text);
      const lowered = text.toLowerCase();
      const prefixMatch = prefix
        ? Prisma.sql`p.search_vector @@ to_tsquery('simple', ${prefix})`
        : Prisma.sql`FALSE`;
      const prefixRank = prefix
        ? Prisma.sql`ts_rank(p.search_vector, to_tsquery('simple', ${prefix}))`
        : Prisma.sql`0`;
      const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT p.id
        FROM products p
        WHERE p.status = 'PUBLISHED'
          AND p.deleted_at IS NULL
          AND p.category_id = ANY(${[...categoryIds]}::uuid[])
          AND EXISTS (
            SELECT 1 FROM product_variants v
            WHERE v.product_id = p.id AND v.is_active AND v.deleted_at IS NULL)
          AND (
            ${prefixMatch}
            OR word_similarity(${text}, p.name) >= ${FUZZY_THRESHOLD}
            OR EXISTS (
              SELECT 1 FROM product_variants v
              WHERE v.product_id = p.id AND v.is_active AND v.deleted_at IS NULL
                AND v.sku ILIKE ${`${escapeLike(text)}%`} ESCAPE '\\')
          )
        ORDER BY
          (lower(p.name) LIKE ${`${escapeLike(lowered)}%`} ESCAPE '\\') DESC,
          greatest(${prefixRank}, word_similarity(${text}, p.name)) DESC,
          p.name,
          p.id
        LIMIT ${limit}`);
      return rows.map((row) => row.id);
    },
  };
}
