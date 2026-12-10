-- Catalogue search (CLAUDE.md §5.4): weighted full-text search over products, and trigram
-- indexes for typo tolerance and autocomplete.

-- pg_trgm is a trusted extension: the database owner (the migration role) may create it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "search_vector" tsvector NOT NULL DEFAULT ''::tsvector;

-- CreateIndex
CREATE INDEX "product_variants_sku_trgm_idx" ON "product_variants" USING GIN ("sku" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "products_search_vector_idx" ON "products" USING GIN ("search_vector");

-- CreateIndex
CREATE INDEX "products_name_trgm_idx" ON "products" USING GIN ("name" gin_trgm_ops);

-- ─── Hand-written: keeping products.search_vector up to date ────────────────────────────────────
-- A generated column cannot read other tables (brand name, variant SKUs), so triggers maintain it.
-- Weights: A = name and SKUs, B = brand, C = spec values and variant names/options,
-- D = descriptions. Each text is indexed
-- with both the 'english' configuration (stemming: "laptops" finds "laptop") and 'simple' (exact
-- words: brand names and model numbers are not stemmed into something else); queries use both.

-- "16 GB 16GB" for a value with a unit (so "16GB" and "16 GB" both match), else the value itself.
-- Units come from the attribute definitions for that key.
CREATE FUNCTION spec_search_text(p_values jsonb) RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(string_agg(
      CASE
        WHEN unit.value IS NULL THEN e.value #>> '{}'
        ELSE concat_ws(' ', e.value #>> '{}', unit.value, (e.value #>> '{}') || unit.value)
      END,
      ' '), '')
  FROM jsonb_each(CASE WHEN jsonb_typeof(p_values) = 'object' THEN p_values ELSE '{}' END) AS e
  LEFT JOIN LATERAL (
    SELECT a.unit AS value FROM attribute_definitions a
    WHERE a.key = e.key AND a.unit IS NOT NULL
    ORDER BY a.created_at
    LIMIT 1
  ) AS unit ON true
  WHERE jsonb_typeof(e.value) IN ('string', 'number')
$$;

CREATE FUNCTION product_search_document(
  p_id uuid,
  p_name text,
  p_short_description text,
  p_description text,
  p_specs jsonb,
  p_brand_id uuid
) RETURNS tsvector
LANGUAGE sql
STABLE
AS $$
  WITH variants AS (
    -- Sellable variants only: their SKUs, names ("32 GB RAM / 1 TB SSD") and option values.
    SELECT
      coalesce(string_agg(v.sku, ' '), '') AS skus,
      coalesce(string_agg(v.name || ' ' || spec_search_text(v.options), ' '), '') AS details
    FROM product_variants v
    WHERE v.product_id = p_id AND v.deleted_at IS NULL AND v.is_active
  ),
  parts AS (
    SELECT
      variants.skus,
      coalesce((SELECT b.name FROM brands b WHERE b.id = p_brand_id), '') AS brand,
      spec_search_text(p_specs) || ' ' || variants.details AS specs
    FROM variants
  )
  SELECT
    setweight(to_tsvector('english', p_name), 'A')
    || setweight(to_tsvector('simple', p_name), 'A')
    || setweight(to_tsvector('simple', parts.skus), 'A')
    || setweight(to_tsvector('english', parts.brand), 'B')
    || setweight(to_tsvector('simple', parts.brand), 'B')
    || setweight(to_tsvector('english', parts.specs), 'C')
    || setweight(to_tsvector('simple', parts.specs), 'C')
    || setweight(to_tsvector('english', coalesce(p_short_description, '')), 'D')
    || setweight(to_tsvector('english', p_description), 'D')
  FROM parts
$$;

-- Recomputed whenever a searched column changes. Listing search_vector in UPDATE OF lets other
-- triggers ask for a refresh (SET search_vector = '') and stops anyone storing their own value.
CREATE FUNCTION products_search_vector() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.search_vector := product_search_document(
    NEW.id, NEW.name, NEW.short_description, NEW.description, NEW.specs, NEW.brand_id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER products_search_vector
  BEFORE INSERT OR UPDATE OF name, short_description, description, specs, brand_id, search_vector
  ON products
  FOR EACH ROW EXECUTE FUNCTION products_search_vector();

-- Variants are part of the product's document. Only the columns it uses refresh it, so stock
-- updates at checkout never touch (or lock) the product row.
CREATE FUNCTION product_variants_refresh_search() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE products SET search_vector = ''::tsvector WHERE id = OLD.product_id;
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.product_id <> OLD.product_id) THEN
    UPDATE products SET search_vector = ''::tsvector WHERE id = NEW.product_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER product_variants_refresh_search
  AFTER INSERT OR DELETE OR UPDATE OF sku, name, options, is_active, deleted_at, product_id
  ON product_variants
  FOR EACH ROW EXECUTE FUNCTION product_variants_refresh_search();

CREATE FUNCTION brands_refresh_search() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE products SET search_vector = ''::tsvector WHERE brand_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER brands_refresh_search
  AFTER UPDATE OF name
  ON brands
  FOR EACH ROW
  WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION brands_refresh_search();

-- Existing rows.
UPDATE products SET search_vector = ''::tsvector;
