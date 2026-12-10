/**
 * A small catalogue with every case the storefront must handle: nested and hidden categories,
 * inherited and overridden attributes, specs on products and on variant options, drafts,
 * archived, deleted and unsellable products, ties in price, and images in every state.
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../src/generated/prisma/client.ts";

const day = (n: number) => new Date(Date.UTC(2026, 10, n, 12));

export interface CatalogFixture {
  categories: Record<
    "computers" | "laptops" | "gaming" | "accessories" | "software" | "clearance" | "old",
    string
  >;
  brands: Record<"acme" | "zenith" | "unused", string>;
  products: Record<
    | "swift"
    | "blade"
    | "rugged"
    | "mouse"
    | "course"
    | "draft"
    | "archived"
    | "deleted"
    | "hidden"
    | "unsellable",
    { id: string; slug: string }
  >;
  variants: Record<
    | "swift16"
    | "swift32"
    | "blade"
    | "rugged"
    | "mouse"
    | "course"
    | "draft"
    | "hidden"
    | "unsellable",
    string
  >;
  taxClassId: string;
}

export async function createCatalogFixture(db: PrismaClient): Promise<CatalogFixture> {
  const tax = await db.taxClass.create({
    data: { code: `std-${randomUUID().slice(0, 8)}`, name: "Standard", rateBasisPoints: 2000 },
  });
  const category = (
    slug: string,
    name: string,
    parentId: string | null,
    position = 0,
    isActive = true,
  ) => db.category.create({ data: { slug, name, parentId, position, isActive } }).then((c) => c.id);

  const computers = await category("computers", "Computers", null, 0);
  const laptops = await category("laptops", "Laptops", computers, 0);
  const gaming = await category("gaming-laptops", "Gaming Laptops", laptops, 0);
  const accessories = await category("accessories", "Accessories", null, 1);
  const software = await category("software", "Software", null, 2);
  const clearance = await category("clearance", "Clearance", null, 3, false);
  const old = await category("old-stock", "Old Stock", clearance, 0);

  await db.attributeDefinition.createMany({
    data: [
      {
        categoryId: laptops,
        key: "ram_gb",
        label: "Memory",
        type: "NUMBER",
        unit: "GB",
        isFilterable: true,
        position: 0,
      },
      {
        categoryId: laptops,
        key: "gpu",
        label: "Graphics",
        type: "TEXT",
        isFilterable: true,
        position: 1,
      },
      {
        categoryId: laptops,
        key: "touchscreen",
        label: "Touchscreen",
        type: "BOOLEAN",
        isFilterable: true,
        position: 2,
      },
      {
        categoryId: laptops,
        key: "weight_kg",
        label: "Weight",
        type: "NUMBER",
        unit: "kg",
        isFilterable: false,
        position: 3,
      },
      {
        categoryId: laptops,
        key: "internal_code",
        label: "Internal",
        type: "TEXT",
        isComparable: false,
        position: 4,
      },
      // Overrides the inherited definition: the nearest category wins.
      {
        categoryId: gaming,
        key: "gpu",
        label: "Graphics card",
        type: "TEXT",
        isFilterable: true,
        position: 0,
      },
    ],
  });

  const brand = (slug: string, name: string) =>
    db.brand.create({ data: { slug, name } }).then((b) => b.id);
  const acme = await brand("acme", "Acme");
  const zenith = await brand("zenith", "Zenith");
  const unused = await brand("unused", "Unused Brand");

  interface Variant {
    sku: string;
    name?: string;
    price: number;
    compareAt?: number;
    stock: number;
    options?: Prisma.InputJsonObject;
    isActive?: boolean;
    lowStockThreshold?: number;
  }
  const product = async (input: {
    slug: string;
    name: string;
    categoryId: string;
    brandId?: string;
    status?: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    published?: Date;
    deleted?: boolean;
    type?: "PHYSICAL" | "DIGITAL";
    specs?: Prisma.InputJsonObject;
    description?: string;
    rating?: [number, number];
    variants: Variant[];
  }) => {
    const status = input.status ?? "PUBLISHED";
    const created = await db.product.create({
      data: {
        slug: input.slug,
        name: input.name,
        categoryId: input.categoryId,
        brandId: input.brandId ?? null,
        taxClassId: tax.id,
        type: input.type ?? "PHYSICAL",
        status,
        publishedAt: status === "PUBLISHED" ? (input.published ?? day(1)) : null,
        deletedAt: input.deleted ? day(20) : null,
        specs: input.specs ?? {},
        description: input.description ?? "",
        ratingTotal: input.rating?.[0] ?? 0,
        ratingCount: input.rating?.[1] ?? 0,
      },
      select: { id: true, slug: true },
    });
    const ids: string[] = [];
    for (const [position, v] of input.variants.entries()) {
      const variant = await db.productVariant.create({
        data: {
          productId: created.id,
          sku: v.sku,
          name: v.name ?? v.sku,
          priceMinor: v.price,
          compareAtPriceMinor: v.compareAt ?? null,
          stock: v.stock,
          options: v.options ?? {},
          isActive: v.isActive ?? true,
          lowStockThreshold: v.lowStockThreshold ?? 5,
          position,
        },
        select: { id: true },
      });
      ids.push(variant.id);
    }
    return { ...created, variantIds: ids };
  };

  const swift = await product({
    slug: "acme-swift-14",
    name: "Acme Swift 14 Laptop",
    categoryId: laptops,
    brandId: acme,
    published: day(1),
    specs: { gpu: "Intel Arc", touchscreen: true, weight_kg: 1.2, internal_code: "X1" },
    rating: [8, 2],
    variants: [
      { sku: "ACME-SW14-16", name: "16 GB RAM", price: 79_900, stock: 10, options: { ram_gb: 16 } },
      {
        sku: "ACME-SW14-32",
        name: "32 GB RAM",
        price: 99_900,

        stock: 0,
        options: { ram_gb: 32 },
      },
    ],
  });
  const blade = await product({
    slug: "zenith-blade",
    name: "Zenith Blade Gaming Laptop",
    categoryId: gaming,
    brandId: zenith,
    published: day(3),
    specs: { gpu: "NVIDIA GeForce RTX 4070 Ti", touchscreen: false },
    rating: [9, 2],
    variants: [
      { sku: "ZEN-BLD-16", price: 149_900, compareAt: 169_900, stock: 2, options: { ram_gb: 16 } },
    ],
  });
  const rugged = await product({
    slug: "acme-rugged",
    name: "Acme Rugged Laptop",
    categoryId: laptops,
    brandId: acme,
    published: day(2),
    specs: { gpu: "Intel Arc", ram_gb: 32 },
    description: "A waterproof field laptop.",
    variants: [{ sku: "ACME-RUG-1", name: "Standard", price: 129_900, stock: 0 }],
  });
  const mouse = await product({
    slug: "acme-wireless-mouse",
    name: "Acme Wireless Mouse",
    categoryId: accessories,
    brandId: acme,
    published: day(4),
    description: "Pairs with any laptop.",
    variants: [{ sku: "ACME-MOUSE", price: 2_999, stock: 100 }],
  });
  const course = await product({
    slug: "cpp-primer-digital",
    name: "C++ Primer Digital Edition",
    categoryId: software,
    type: "DIGITAL",
    published: day(5),
    variants: [{ sku: "CPP-PRIMER", price: 2_999, stock: 50 }],
  });
  const draft = await product({
    slug: "draft-laptop",
    name: "Draft Laptop",
    categoryId: laptops,
    status: "DRAFT",
    variants: [{ sku: "DRAFT-1", price: 100, stock: 1 }],
  });
  const archived = await product({
    slug: "archived-laptop",
    name: "Archived Laptop",
    categoryId: laptops,
    status: "ARCHIVED",
    variants: [{ sku: "ARCH-1", price: 100, stock: 1 }],
  });
  const deleted = await product({
    slug: "deleted-laptop",
    name: "Deleted Laptop",
    categoryId: laptops,
    deleted: true,
    variants: [{ sku: "DEL-1", price: 100, stock: 1 }],
  });
  const hidden = await product({
    slug: "hidden-laptop",
    name: "Hidden Laptop",
    categoryId: old,
    variants: [{ sku: "HID-1", price: 100, stock: 1 }],
  });
  const unsellable = await product({
    slug: "unsellable-laptop",
    name: "Unsellable Laptop",
    categoryId: laptops,
    variants: [{ sku: "UNS-1", price: 100, stock: 1, isActive: false }],
  });

  const image = (productId: string, position: number, status: "READY" | "PENDING" | "FAILED") =>
    db.productImage.create({
      data: {
        productId,
        storageKey: `products/${randomUUID()}`,
        altText: `Image ${String(position)}`,
        position,
        status,
        ...(status === "READY" ? { width: 1000, height: 800 } : {}),
      },
    });
  await image(swift.id, 1, "READY");
  await image(swift.id, 0, "READY");
  await image(swift.id, 2, "PENDING");
  await image(swift.id, 3, "FAILED");

  const ref = (p: { id: string; slug: string }) => ({ id: p.id, slug: p.slug });
  return {
    categories: { computers, laptops, gaming, accessories, software, clearance, old },
    brands: { acme, zenith, unused },
    products: {
      swift: ref(swift),
      blade: ref(blade),
      rugged: ref(rugged),
      mouse: ref(mouse),
      course: ref(course),
      draft: ref(draft),
      archived: ref(archived),
      deleted: ref(deleted),
      hidden: ref(hidden),
      unsellable: ref(unsellable),
    },
    variants: {
      swift16: swift.variantIds[0] ?? "",
      swift32: swift.variantIds[1] ?? "",
      blade: blade.variantIds[0] ?? "",
      rugged: rugged.variantIds[0] ?? "",
      mouse: mouse.variantIds[0] ?? "",
      course: course.variantIds[0] ?? "",
      draft: draft.variantIds[0] ?? "",
      hidden: hidden.variantIds[0] ?? "",
      unsellable: unsellable.variantIds[0] ?? "",
    },
    taxClassId: tax.id,
  };
}
