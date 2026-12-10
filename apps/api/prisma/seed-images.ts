/**
 * Development placeholder images for seeded products, so the storefront has real responsive
 * images to work with. Each is a simple drawing (no text, so no fonts needed) in the brand's
 * colour scale, processed by the same pipeline as uploads and stored with the configured driver.
 *
 * Idempotent: products that already have images are skipped.
 */
import sharp from "sharp";
import brand from "../../../packages/ui/src/tokens/brand.json" with { type: "json" };
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { storeImage } from "../src/lib/images.ts";
import type { ObjectStorage } from "../src/lib/storage.ts";

const scale = brand.colors.primary.scale;
const accent = brand.colors.accent.scale;

/** One drawing per top-level category, on a 100×100 grid. */
const DRAWINGS: Record<string, string> = {
  laptops: `
    <rect x="18" y="22" width="64" height="42" rx="3" fill="${scale["800"]}"/>
    <rect x="22" y="26" width="56" height="34" rx="1" fill="${scale["300"]}"/>
    <path d="M10 68 H90 L84 76 H16 Z" fill="${scale["700"]}"/>`,
  components: `
    <rect x="26" y="26" width="48" height="48" rx="4" fill="${scale["800"]}"/>
    <rect x="36" y="36" width="28" height="28" rx="2" fill="${accent["400"]}"/>
    ${[32, 42, 52, 62]
      .map(
        (p) =>
          `<rect x="${String(p)}" y="18" width="4" height="8" fill="${scale["600"]}"/>` +
          `<rect x="${String(p)}" y="74" width="4" height="8" fill="${scale["600"]}"/>` +
          `<rect x="18" y="${String(p)}" width="8" height="4" fill="${scale["600"]}"/>` +
          `<rect x="74" y="${String(p)}" width="8" height="4" fill="${scale["600"]}"/>`,
      )
      .join("")}`,
  software: `
    <circle cx="50" cy="50" r="30" fill="${scale["700"]}"/>
    <circle cx="50" cy="50" r="22" fill="${scale["300"]}"/>
    <circle cx="50" cy="50" r="7" fill="${scale["50"]}"/>`,
  accessories: `
    <rect x="16" y="40" width="50" height="24" rx="4" fill="${scale["800"]}"/>
    ${[22, 30, 38, 46, 54]
      .map(
        (x) => `<rect x="${String(x)}" y="46" width="6" height="5" rx="1" fill="${scale["300"]}"/>`,
      )
      .join("")}
    <rect x="26" y="55" width="30" height="4" rx="1" fill="${scale["300"]}"/>
    <rect x="70" y="40" width="14" height="24" rx="7" fill="${accent["400"]}"/>`,
};

function placeholderSvg(category: string, variant: number): string {
  const drawing = DRAWINGS[category] ?? DRAWINGS.accessories ?? "";
  const [from, to] = variant === 0 ? [scale["50"], scale["100"]] : [scale["100"], scale["200"]];
  const transform = variant === 0 ? "" : `transform="rotate(-8 50 50) scale(0.9) translate(5 5)"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
    </linearGradient></defs>
    <rect width="100" height="100" fill="url(#g)"/>
    <g ${transform}>${drawing}</g>
  </svg>`;
}

export interface SeedImagesOptions {
  storage: ObjectStorage;
  log: (message: string) => void;
  /** Pixel size of the square placeholders (tests use small ones). */
  size?: number;
  /** Images per product. */
  perProduct?: number;
}

export async function seedImages(db: PrismaClient, options: SeedImagesOptions): Promise<number> {
  const size = options.size ?? 1200;
  const perProduct = options.perProduct ?? 2;
  const products = await db.product.findMany({
    where: { images: { none: {} } },
    select: {
      id: true,
      name: true,
      category: { select: { id: true, slug: true, parentId: true } },
    },
    orderBy: { name: "asc" },
  });
  const categories = await db.category.findMany({
    select: { id: true, slug: true, parentId: true },
  });
  const byId = new Map(categories.map((c) => [c.id, c]));
  const topLevel = (id: string): string => {
    let current = byId.get(id);
    while (current?.parentId) current = byId.get(current.parentId);
    return current?.slug ?? "";
  };

  let created = 0;
  for (const product of products) {
    for (let index = 0; index < perProduct; index++) {
      const png = await sharp(Buffer.from(placeholderSvg(topLevel(product.category.id), index)))
        .resize(size, size)
        .png()
        .toBuffer();
      const stored = await storeImage(options.storage, "products", png);
      await db.productImage.create({
        data: {
          productId: product.id,
          storageKey: stored.storageKey,
          altText: index === 0 ? product.name : `${product.name}, another view`,
          width: stored.width,
          height: stored.height,
          position: index,
          status: "READY",
        },
      });
      created += 1;
    }
  }
  options.log(
    created === 0
      ? "Product images already present."
      : `Created ${String(created)} product images.`,
  );
  return created;
}
