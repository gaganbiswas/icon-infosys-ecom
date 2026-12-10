/** The development seed (prisma/seed.ts) against the test database, as the app role. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seed, slugify } from "../prisma/seed.ts";
import type { SeedOptions } from "../prisma/seed.ts";
import { BRANDS, CMS_PAGES, PRODUCTS, SHIPPING_METHODS } from "../prisma/seed-data.ts";
import { seedImages } from "../prisma/seed-images.ts";
import { POSTERS, seedPosters, seedReviews } from "../prisma/seed-showcase.ts";
import { localStorage } from "../src/lib/storage.ts";
import { verifyPassword } from "../src/lib/password.ts";
import { connectTestDatabases, resetDatabase } from "./db.ts";
import type { TestDatabases } from "./db.ts";
import { integrationEnv } from "./integration-env.ts";

let dbs: TestDatabases;

beforeAll(() => {
  dbs = connectTestDatabases(integrationEnv());
});

afterAll(async () => {
  await dbs.disconnect();
});

beforeEach(async () => {
  await resetDatabase(dbs.migrator);
});

function options(overrides: Partial<SeedOptions> = {}): SeedOptions & { messages: string[] } {
  const messages: string[] = [];
  return {
    adminEmail: "Admin@Example.com ",
    adminPassword: "a long dev password",
    log: (message) => messages.push(message),
    messages,
    ...overrides,
  };
}

async function counts(db: TestDatabases["app"]) {
  const [products, variants, categories, brands, movements, admins, pages, shipping] =
    await Promise.all([
      db.product.count(),
      db.productVariant.count(),
      db.category.count(),
      db.brand.count(),
      db.inventoryMovement.count(),
      db.adminUser.count(),
      db.cmsPage.count(),
      db.shippingMethod.count(),
    ]);
  return { products, variants, categories, brands, movements, admins, pages, shipping };
}

describe("development seed", () => {
  it("loads the demo catalogue, shipping, content and one admin", async () => {
    await seed(dbs.app, options());
    const totals = await counts(dbs.app);
    expect(totals).toMatchObject({
      products: PRODUCTS.length,
      variants: PRODUCTS.reduce((sum, product) => sum + product.variants.length, 0),
      brands: BRANDS.length,
      admins: 1,
      pages: CMS_PAGES.length,
      shipping: SHIPPING_METHODS.length,
    });
    expect(totals.categories).toBeGreaterThan(20);
  });

  it("is idempotent: a second run adds nothing and keeps the admin password", async () => {
    await seed(dbs.app, options());
    const first = await counts(dbs.app);
    const admin = await dbs.app.adminUser.findUniqueOrThrow({
      where: { email: "admin@example.com" },
    });

    const second = options({ adminPassword: "a different password" });
    await seed(dbs.app, second);
    expect(await counts(dbs.app)).toEqual(first);
    const again = await dbs.app.adminUser.findUniqueOrThrow({
      where: { email: "admin@example.com" },
    });
    expect(again.passwordHash).toBe(admin.passwordHash);
    expect(second.messages.join("\n")).toContain("already exists");
  });

  it("creates the admin as a normalised-email SUPER_ADMIN with an Argon2id hash and no MFA yet", async () => {
    await seed(dbs.app, options());
    const admin = await dbs.app.adminUser.findUniqueOrThrow({
      where: { email: "admin@example.com" },
    });
    expect(admin.role).toBe("SUPER_ADMIN");
    expect(admin.totpEnabledAt).toBeNull();
    expect(await verifyPassword(admin.passwordHash, "a long dev password")).toBe(true);
  });

  it("generates and reports a random admin password when none is given", async () => {
    const run = options({ adminPassword: undefined });
    await seed(dbs.app, run);
    const generated = /generated password: (\S+)/.exec(run.messages.join("\n"))?.[1];
    expect(generated).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const admin = await dbs.app.adminUser.findUniqueOrThrow({
      where: { email: "admin@example.com" },
    });
    expect(await verifyPassword(admin.passwordHash, generated ?? "")).toBe(true);
  });

  it("refuses a short admin password", async () => {
    await expect(seed(dbs.app, options({ adminPassword: "short" }))).rejects.toThrow(
      /at least 10 characters/,
    );
  });

  it("records opening stock in the ledger and keeps digital products unbuyable until keys exist", async () => {
    await seed(dbs.app, options());
    const variants = await dbs.app.productVariant.findMany({
      include: { inventoryMovements: true, product: { select: { type: true } } },
    });
    for (const variant of variants) {
      const ledger = variant.inventoryMovements.reduce((sum, movement) => sum + movement.delta, 0);
      expect(ledger, variant.sku).toBe(variant.stock);
      if (variant.product.type === "DIGITAL") expect(variant.stock, variant.sku).toBe(0);
    }
  });
});

describe("seedImages", () => {
  // Encodes AVIF and WebP for every seeded product: slow on small CI runners.
  it("gives every product ready, responsive images once", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "icon-seed-media-"));
    try {
      await seed(dbs.app, options());
      const storage = localStorage({ dir, publicBaseUrl: "http://localhost:4000/media" });
      const log = () => undefined;
      const created = await seedImages(dbs.app, { storage, log, size: 320, perProduct: 1 });
      expect(created).toBe(PRODUCTS.length);
      const images = await dbs.app.productImage.findMany();
      expect(images.every((i) => i.status === "READY" && i.width === 320 && i.altText !== "")).toBe(
        true,
      );
      const first = images[0]?.storageKey ?? "";
      for (const format of ["avif", "webp"]) {
        const bytes = await storage.get("public", `${first}/320.${format}`);
        expect(bytes.length).toBeGreaterThan(0);
      }
      // Re-running adds nothing.
      expect(await seedImages(dbs.app, { storage, log, size: 320 })).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("seed showcase", () => {
  // Generates and encodes poster artwork: slow on small CI runners.
  it("creates posters and approved reviews once, with product ratings to match", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "icon-seed-posters-"));
    try {
      await seed(dbs.app, options());
      const storage = localStorage({ dir, publicBaseUrl: "http://localhost:4000/media" });
      const log = () => undefined;
      expect(await seedPosters(dbs.app, storage, log)).toBe(POSTERS.length);
      const posters = await dbs.app.poster.findMany();
      expect(posters.every((p) => p.isEnabled && p.imageStatus === "READY")).toBe(true);
      const banner = posters.find((p) => p.placement === "CATEGORY_BANNER");
      expect(banner?.categoryId).not.toBeNull();
      const hero = posters.find((p) => p.placement === "HOME_HERO");
      expect(
        (await storage.get("public", `${hero?.desktopImageKey ?? ""}/1920.webp`)).length,
      ).toBeGreaterThan(0);
      expect(
        (await storage.get("public", `${hero?.mobileImageKey ?? ""}/1080.avif`)).length,
      ).toBeGreaterThan(0);

      const created = await seedReviews(dbs.app, log);
      expect(created).toBeGreaterThan(0);
      const legion = await dbs.app.product.findUniqueOrThrow({
        where: { slug: "lenovo-legion-5-gaming-laptop" },
      });
      expect(legion).toMatchObject({ ratingCount: 3, ratingTotal: 14 });
      const reviewer = await dbs.app.user.findFirstOrThrow({
        where: { email: "demo.reviewer1@example.com" },
      });
      expect(reviewer.passwordHash).toMatch(/^\$argon2id\$/);

      expect(await seedPosters(dbs.app, storage, log)).toBe(0);
      expect(await seedReviews(dbs.app, log)).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("slugify", () => {
  it("makes URL-safe slugs", () => {
    expect(slugify("TP-Link")).toBe("tp-link");
    expect(slugify("  Café Crème & Co. ")).toBe("cafe-creme-co");
    expect(slugify("RTX 4070 Ti")).toBe("rtx-4070-ti");
  });
});
