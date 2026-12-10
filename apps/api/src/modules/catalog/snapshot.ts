/**
 * The small, rarely-changing part of the catalogue (categories, attribute definitions, brands),
 * loaded and cached as one snapshot, and the pure lookups built on it: tree, visibility,
 * breadcrumbs, inherited attributes, value formatting.
 */
import type { CategoryNode, SpecEntry, SpecValue } from "@icon/shared/catalog";
import { z } from "zod";

export const catalogSnapshotSchema = z.object({
  categories: z.array(
    z.object({
      id: z.string(),
      parentId: z.string().nullable(),
      name: z.string(),
      slug: z.string(),
      description: z.string().nullable(),
      position: z.int(),
      isActive: z.boolean(),
      metaTitle: z.string().nullable(),
      metaDescription: z.string().nullable(),
    }),
  ),
  attributes: z.array(
    z.object({
      categoryId: z.string(),
      key: z.string(),
      label: z.string(),
      type: z.enum(["TEXT", "NUMBER", "BOOLEAN", "ENUM"]),
      unit: z.string().nullable(),
      isFilterable: z.boolean(),
      isComparable: z.boolean(),
      position: z.int(),
    }),
  ),
  brands: z.array(z.object({ id: z.string(), slug: z.string(), name: z.string() })),
});

export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>;
export type CategoryRow = CatalogSnapshot["categories"][number];
export type AttributeRow = CatalogSnapshot["attributes"][number];
export type BrandRow = CatalogSnapshot["brands"][number];

const byPositionThenName = (a: CategoryRow, b: CategoryRow) =>
  a.position - b.position || a.name.localeCompare(b.name, "en-GB");

export class CatalogIndex {
  private readonly categories = new Map<string, CategoryRow>();
  private readonly slugs = new Map<string, CategoryRow>();
  private readonly children = new Map<string | null, CategoryRow[]>();
  private readonly attributesByCategory = new Map<string, AttributeRow[]>();
  private readonly brandSlugs = new Map<string, BrandRow>();
  private readonly brandIds = new Map<string, BrandRow>();
  private readonly visible = new Set<string>();

  constructor(snapshot: CatalogSnapshot) {
    for (const category of snapshot.categories) {
      this.categories.set(category.id, category);
      this.slugs.set(category.slug, category);
      const siblings = this.children.get(category.parentId) ?? [];
      siblings.push(category);
      this.children.set(category.parentId, siblings);
    }
    for (const siblings of this.children.values()) siblings.sort(byPositionThenName);
    for (const attribute of snapshot.attributes) {
      const list = this.attributesByCategory.get(attribute.categoryId) ?? [];
      list.push(attribute);
      this.attributesByCategory.set(attribute.categoryId, list);
    }
    for (const brand of snapshot.brands) {
      this.brandSlugs.set(brand.slug, brand);
      this.brandIds.set(brand.id, brand);
    }
    // A category is visible when it and every ancestor are active (hiding a parent hides its tree).
    const walk = (parentId: string | null) => {
      for (const child of this.children.get(parentId) ?? []) {
        if (!child.isActive) continue;
        this.visible.add(child.id);
        walk(child.id);
      }
    };
    walk(null);
  }

  /** A visible category by slug; undefined for unknown or hidden ones. */
  categoryBySlug(slug: string): CategoryRow | undefined {
    const category = this.slugs.get(slug);
    return category && this.visible.has(category.id) ? category : undefined;
  }

  category(id: string): CategoryRow | undefined {
    return this.categories.get(id);
  }

  isVisible(categoryId: string): boolean {
    return this.visible.has(categoryId);
  }

  visibleCategoryIds(): string[] {
    return [...this.visible];
  }

  /** The visible tree, ordered by position then name. */
  tree(): CategoryNode[] {
    const build = (parentId: string | null): CategoryNode[] =>
      (this.children.get(parentId) ?? [])
        .filter((category) => this.visible.has(category.id))
        .map((category) => ({
          id: category.id,
          slug: category.slug,
          name: category.name,
          children: build(category.id),
        }));
    return build(null);
  }

  visibleChildren(categoryId: string): CategoryRow[] {
    return (this.children.get(categoryId) ?? []).filter((c) => this.visible.has(c.id));
  }

  /** The category and its visible descendants. */
  subtreeIds(categoryId: string): string[] {
    const ids = [categoryId];
    // The array iterator re-reads the length, so children pushed here are visited too.
    for (const id of ids) {
      for (const child of this.visibleChildren(id)) ids.push(child.id);
    }
    return ids;
  }

  /** From the root down to and including the category. */
  ancestry(categoryId: string): CategoryRow[] {
    const path: CategoryRow[] = [];
    const seen = new Set<string>();
    let current = this.categories.get(categoryId);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      path.unshift(current);
      current = current.parentId === null ? undefined : this.categories.get(current.parentId);
    }
    return path;
  }

  /**
   * Attributes that apply to products in a category: its own and those inherited from ancestors.
   * When a key is defined at several levels, the definition nearest the category wins.
   */
  attributesFor(categoryId: string): AttributeRow[] {
    // An override replaces the inherited definition but keeps its place in the order.
    const byKey = new Map<string, { attribute: AttributeRow; depth: number; position: number }>();
    this.ancestry(categoryId).forEach((category, depth) => {
      for (const attribute of this.attributesByCategory.get(category.id) ?? []) {
        const inherited = byKey.get(attribute.key);
        byKey.set(
          attribute.key,
          inherited
            ? { ...inherited, attribute }
            : { attribute, depth, position: attribute.position },
        );
      }
    });
    return [...byKey.values()]
      .sort((a, b) => a.depth - b.depth || a.position - b.position)
      .map((entry) => entry.attribute);
  }

  brandBySlug(slug: string): BrandRow | undefined {
    return this.brandSlugs.get(slug);
  }

  brandById(id: string): BrandRow | undefined {
    return this.brandIds.get(id);
  }

  /** Visible top-level categories: places to go when a search finds nothing. */
  topLevel(): CategoryRow[] {
    return (this.children.get(null) ?? []).filter((c) => this.visible.has(c.id));
  }

  brands(): BrandRow[] {
    return [...this.brandSlugs.values()].sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  }
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

/** How a spec value reads to people: "16 GB", "Yes", "Windows 11 Home". */
export function formatSpecValue(value: SpecValue, unit: string | null): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const text = typeof value === "number" ? NUMBER_FORMAT.format(value) : value;
  return unit ? `${text} ${unit}` : text;
}

export function isSpecValue(value: unknown): value is SpecValue {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/**
 * Spec values in the attribute order, for the attributes that are defined. Values for unknown
 * keys, and values of the wrong kind (e.g. an object), are left out.
 */
export function specEntries(values: unknown, attributes: readonly AttributeRow[]): SpecEntry[] {
  if (typeof values !== "object" || values === null || Array.isArray(values)) return [];
  const record = values as Record<string, unknown>;
  const entries: SpecEntry[] = [];
  for (const attribute of attributes) {
    const value = record[attribute.key];
    if (!isSpecValue(value)) continue;
    entries.push({
      key: attribute.key,
      label: attribute.label,
      value,
      display: formatSpecValue(value, attribute.unit),
    });
  }
  return entries;
}

/**
 * A filter value from the URL as the JSON value stored for that attribute type, or undefined
 * when it cannot be one (such values are ignored, §15.3).
 */
export function parseFilterValue(raw: string, type: AttributeRow["type"]): SpecValue | undefined {
  switch (type) {
    case "NUMBER": {
      if (!/^-?\d+$/.test(raw) && !/^-?\d+\.\d+$/.test(raw)) return undefined;
      const value = Number(raw);
      return Number.isFinite(value) ? value : undefined;
    }
    case "BOOLEAN":
      if (raw === "true") return true;
      if (raw === "false") return false;
      return undefined;
    case "TEXT":
    case "ENUM":
      return raw;
  }
}
