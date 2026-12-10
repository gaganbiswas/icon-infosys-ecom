/**
 * Development seed (CLAUDE.md §4): demo catalogue, shipping, a coupon, CMS pages, settings and the
 * first SUPER_ADMIN. Run with `npm run db:seed`. Refuses to run in production.
 *
 * Idempotent: everything is matched on a natural key (slug, code, SKU, email) and existing rows
 * are left untouched, so re-running never duplicates data or overwrites edits made since.
 * It connects as the app role (DATABASE_URL), the same DML-only access the API has.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { Redis } from "ioredis";
import { loadConfig } from "../src/config.ts";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { redisJsonCache } from "../src/lib/cache.ts";
import { hashPassword } from "../src/lib/password.ts";
import { createStorage } from "../src/lib/storage.ts";
import {
  ATTRIBUTES,
  BRANDS,
  CATEGORIES,
  CMS_PAGES,
  COUPONS,
  PRODUCTS,
  SETTINGS,
  SHIPPING_METHODS,
  TAX_CLASSES,
} from "./seed-data.ts";
import type { SeedCategory } from "./seed-data.ts";
import { seedImages } from "./seed-images.ts";
import { seedPosters, seedReviews } from "./seed-showcase.ts";

export interface SeedOptions {
  adminEmail: string;
  /** Used only when the admin does not exist yet. Undefined: generate a random one. */
  adminPassword: string | undefined;
  log: (message: string) => void;
}

const MIN_PASSWORD_LENGTH = 10;

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function seedCategories(
  db: PrismaClient,
  categories: SeedCategory[],
  parentId: string | null,
  ids: Map<string, string>,
): Promise<void> {
  for (const [position, category] of categories.entries()) {
    const row = await db.category.upsert({
      where: { slug: category.slug },
      create: { slug: category.slug, name: category.name, position, parentId },
      update: {},
      select: { id: true },
    });
    ids.set(category.slug, row.id);
    if (category.children) await seedCategories(db, category.children, row.id, ids);
  }
}

function required<T>(map: Map<string, T>, key: string, what: string): T {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Seed data refers to unknown ${what} "${key}"`);
  return value;
}

async function seedCatalogue(db: PrismaClient): Promise<void> {
  const taxClassIds = new Map<string, string>();
  for (const taxClass of TAX_CLASSES) {
    const row = await db.taxClass.upsert({
      where: { code: taxClass.code },
      create: taxClass,
      update: {},
      select: { id: true },
    });
    taxClassIds.set(taxClass.code, row.id);
  }

  const categoryIds = new Map<string, string>();
  await seedCategories(db, CATEGORIES, null, categoryIds);

  for (const [slug, attributes] of Object.entries(ATTRIBUTES)) {
    const categoryId = required(categoryIds, slug, "category");
    for (const [position, attribute] of attributes.entries()) {
      await db.attributeDefinition.upsert({
        where: { categoryId_key: { categoryId, key: attribute.key } },
        create: {
          categoryId,
          key: attribute.key,
          label: attribute.label,
          type: attribute.type,
          unit: attribute.unit ?? null,
          options: attribute.options ?? [],
          isFilterable: attribute.isFilterable ?? false,
          position,
        },
        update: {},
      });
    }
  }

  const brandIds = new Map<string, string>();
  for (const name of BRANDS) {
    const row = await db.brand.upsert({
      where: { name },
      create: { name, slug: slugify(name) },
      update: {},
      select: { id: true },
    });
    brandIds.set(name, row.id);
  }

  const publishedAt = new Date();
  for (const product of PRODUCTS) {
    const row = await db.product.upsert({
      where: { slug: product.slug },
      create: {
        slug: product.slug,
        name: product.name,
        type: product.type,
        status: "PUBLISHED",
        publishedAt,
        shortDescription: product.shortDescription,
        description: product.description,
        specs: product.specs,
        categoryId: required(categoryIds, product.category, "category"),
        brandId: required(brandIds, product.brand, "brand"),
        taxClassId: required(taxClassIds, product.taxClass, "tax class"),
      },
      update: {},
      select: { id: true },
    });

    for (const [position, variant] of product.variants.entries()) {
      const existing = await db.productVariant.findUnique({
        where: { sku: variant.sku },
        select: { id: true },
      });
      if (existing) continue;
      // A new variant and its opening stock movement are written together, so the stock ledger
      // always explains the stock level.
      await db.$transaction(async (tx) => {
        const created = await tx.productVariant.create({
          data: {
            productId: row.id,
            sku: variant.sku,
            name: variant.name,
            priceMinor: variant.priceMinor,
            compareAtPriceMinor: variant.compareAtPriceMinor ?? null,
            stock: variant.stock,
            weightGrams: variant.weightGrams ?? null,
            options: variant.options ?? {},
            position,
          },
          select: { id: true },
        });
        if (variant.stock > 0) {
          await tx.inventoryMovement.create({
            data: {
              variantId: created.id,
              delta: variant.stock,
              stockAfter: variant.stock,
              reason: "RESTOCK",
              note: "Opening stock (development seed)",
            },
          });
        }
      });
    }
  }
}

async function seedCommerce(db: PrismaClient): Promise<void> {
  for (const [position, method] of SHIPPING_METHODS.entries()) {
    const { rateBands, ...fields } = method;
    const row = await db.shippingMethod.upsert({
      where: { code: method.code },
      create: {
        ...fields,
        freeOverMinor: fields.freeOverMinor ?? null,
        estimatedDaysMin: fields.estimatedDaysMin ?? null,
        estimatedDaysMax: fields.estimatedDaysMax ?? null,
        position,
      },
      update: {},
      select: { id: true },
    });
    for (const band of rateBands ?? []) {
      await db.shippingRateBand.upsert({
        where: {
          shippingMethodId_maxWeightGrams: {
            shippingMethodId: row.id,
            maxWeightGrams: band.maxWeightGrams,
          },
        },
        create: { shippingMethodId: row.id, ...band },
        update: {},
      });
    }
  }

  for (const coupon of COUPONS) {
    await db.coupon.upsert({
      where: { code: coupon.code },
      create: { ...coupon, maxUsesPerUser: coupon.maxUsesPerUser ?? null },
      update: {},
    });
  }
}

async function seedContent(db: PrismaClient): Promise<void> {
  const publishedAt = new Date();
  for (const page of CMS_PAGES) {
    await db.cmsPage.upsert({
      where: { slug: page.slug },
      create: {
        ...page,
        bodyHtml: `<p>Placeholder for development. Replace before launch.</p>`,
        isPublished: true,
        publishedAt,
      },
      update: {},
    });
  }
  for (const [key, value] of Object.entries(SETTINGS)) {
    await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: {} });
  }
}

async function seedAdmin(db: PrismaClient, options: SeedOptions): Promise<void> {
  const email = options.adminEmail.trim().toLowerCase();
  const existing = await db.adminUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    options.log(`Admin ${email} already exists; password unchanged.`);
    return;
  }
  const provided = options.adminPassword;
  if (provided !== undefined && provided.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `SEED_ADMIN_PASSWORD must be at least ${String(MIN_PASSWORD_LENGTH)} characters.`,
    );
  }
  const password = provided ?? randomBytes(18).toString("base64url");
  await db.adminUser.create({
    data: {
      email,
      fullName: "Store Administrator",
      passwordHash: await hashPassword(password),
      role: "SUPER_ADMIN",
    },
  });
  options.log(
    provided === undefined
      ? `Created SUPER_ADMIN ${email} with generated password: ${password}\n` +
          "  It is shown only once. TOTP enrolment is required at first sign-in."
      : `Created SUPER_ADMIN ${email} with the password from SEED_ADMIN_PASSWORD.`,
  );
}

export async function seed(db: PrismaClient, options: SeedOptions): Promise<void> {
  await seedCatalogue(db);
  await seedCommerce(db);
  await seedContent(db);
  await seedAdmin(db, options);
}

/** `KEY=` in .env yields an empty string, which means "not set". */
function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === "" ? undefined : value;
}

async function main(): Promise<void> {
  const rootEnv = path.resolve(import.meta.dirname, "..", "..", "..", ".env");
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  const { NODE_ENV, DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = process.env;

  if (NODE_ENV === "production") {
    throw new Error("The development seed never runs in production.");
  }
  if (!DATABASE_URL) throw new Error("DATABASE_URL is required.");

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });
  const log = (message: string): void => {
    process.stdout.write(`${message}\n`);
  };
  try {
    await seed(db, {
      adminEmail: nonEmpty(SEED_ADMIN_EMAIL) ?? "admin@example.com",
      adminPassword: nonEmpty(SEED_ADMIN_PASSWORD),
      log,
    });
    // Images and the cache need the full API configuration (storage driver, Redis).
    const config = loadConfig();
    const storage = createStorage(config.storage);
    await seedImages(db, { storage, log });
    await seedPosters(db, storage, log);
    await seedReviews(db, log);
    await clearCatalogCache(config.redisUrl, log);
    log("Seed complete.");
  } finally {
    await db.$disconnect();
  }
}

/** The API caches catalogue reads; drop them so seeded changes show at once. Best effort. */
async function clearCatalogCache(redisUrl: string, log: (message: string) => void): Promise<void> {
  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 3_000,
  });
  try {
    await redis.connect();
    await redisJsonCache(redis, "catalog", { warn: () => undefined }).invalidateAll();
  } catch {
    log("Could not clear the catalogue cache (is Redis running?); it expires within 5 minutes.");
  } finally {
    redis.disconnect();
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    process.stderr.write(
      `Seed failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
