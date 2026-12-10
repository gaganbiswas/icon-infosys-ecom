/**
 * Development showcase content: posters (with generated artwork in the brand colours, no text:
 * the storefront sets the headline in HTML) and a few approved reviews from demo customers.
 *
 * Idempotent: posters are created only when there are none, reviews only when there are none.
 * Demo customers get the hash of a random password that is thrown away, so nobody can sign in
 * as them.
 */
import { POSTER_FORMATS } from "@icon/shared/content";
import type { PosterPlacement } from "@icon/shared/content";
import sharp from "sharp";
import brand from "../../../packages/ui/src/tokens/brand.json" with { type: "json" };
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { storePosterImage } from "../src/lib/images.ts";
import { hashPassword } from "../src/lib/password.ts";
import { generateToken } from "../src/lib/tokens.ts";
import type { ObjectStorage } from "../src/lib/storage.ts";

const primary = brand.colors.primary.scale;
const secondary = brand.colors.secondary.scale;

type Motif = "laptop" | "chip" | "disc" | "lines";

/** A motif on a 100×100 grid, in light strokes so text set over the dark field stays readable. */
function motif(kind: Motif): string {
  const stroke = `fill="none" stroke="${primary["300"]}" stroke-width="1.2"`;
  switch (kind) {
    case "laptop":
      return `<rect x="22" y="24" width="56" height="38" rx="2" ${stroke}/>
        <rect x="26" y="28" width="48" height="30" fill="${primary["700"]}"/>
        <path d="M14 66 H86 L80 72 H20 Z" ${stroke}/>
        <circle cx="62" cy="38" r="9" fill="${secondary["400"]}"/>`;
    case "chip":
      return `<rect x="30" y="30" width="40" height="40" rx="3" ${stroke}/>
        <rect x="40" y="40" width="20" height="20" fill="${secondary["400"]}"/>
        ${[36, 44, 52, 60]
          .map(
            (p) =>
              `<path d="M${String(p)} 22 V30 M${String(p)} 70 V78 M22 ${String(p)} H30 M70 ${String(p)} H78" ${stroke}/>`,
          )
          .join("")}`;
    case "disc":
      return `<circle cx="50" cy="50" r="30" ${stroke}/>
        <circle cx="50" cy="50" r="20" ${stroke}/>
        <circle cx="50" cy="50" r="6" fill="${secondary["400"]}"/>`;
    case "lines":
      return [20, 35, 50, 65, 80].map((y) => `<path d="M0 ${String(y)} H100" ${stroke}/>`).join("");
  }
}

/** Dark field, motif to one side: the right on wide images, the bottom on square ones. */
function posterSvg(kind: Motif, width: number, height: number): string {
  const size = Math.min(height, width) * 0.9;
  const wide = width / height > 1.5;
  const x = wide ? width - size - width * 0.06 : (width - size) / 2;
  const y = wide ? (height - size) / 2 : height - size * 0.95;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">
    <rect width="100%" height="100%" fill="${primary["900"]}"/>
    <rect x="${String(wide ? width * 0.55 : 0)}" y="${String(wide ? 0 : height * 0.45)}"
      width="100%" height="100%" fill="${primary["800"]}"/>
    <g transform="translate(${String(x)} ${String(y)}) scale(${String(size / 100)})">${motif(kind)}</g>
  </svg>`;
}

async function art(kind: Motif, format: { width: number; height: number }): Promise<Buffer> {
  return sharp(Buffer.from(posterSvg(kind, format.width, format.height)))
    .png()
    .toBuffer();
}

interface SeedPoster {
  placement: PosterPlacement;
  category?: string;
  motif: Motif;
  headline: string;
  subtext?: string;
  cta?: { label: string; href: string };
  alt: string;
  priority: number;
}

export const POSTERS: SeedPoster[] = [
  {
    placement: "HOME_HERO",
    motif: "laptop",
    headline: "Gaming laptops, ready out of the box",
    subtext: "RTX graphics, fast screens and room to upgrade.",
    cta: { label: "Shop gaming laptops", href: "/c/gaming-laptops" },
    alt: "Illustration of an open laptop",
    priority: 30,
  },
  {
    placement: "HOME_HERO",
    motif: "chip",
    headline: "Build or upgrade your PC",
    subtext: "Processors, graphics cards, memory and storage from the brands you trust.",
    cta: { label: "Shop components", href: "/c/components" },
    alt: "Illustration of a processor chip",
    priority: 20,
  },
  {
    placement: "HOME_HERO",
    motif: "disc",
    headline: "Software, delivered by email",
    subtext: "Your licence key arrives as soon as your payment clears.",
    cta: { label: "Shop software", href: "/c/software" },
    alt: "Illustration of a disc",
    priority: 10,
  },
  {
    placement: "PROMO_STRIP",
    motif: "lines",
    headline: "Free delivery across India on orders over ₹2,999",
    alt: "Decorative stripes",
    priority: 10,
  },
  {
    placement: "CATEGORY_BANNER",
    category: "laptops",
    motif: "laptop",
    headline: "Laptops for work, study and play",
    subtext: "Compare specs side by side to find the right one.",
    alt: "Illustration of an open laptop",
    priority: 10,
  },
];

export async function seedPosters(
  db: PrismaClient,
  storage: ObjectStorage,
  log: (message: string) => void,
): Promise<number> {
  if ((await db.poster.count()) > 0) {
    log("Posters already present.");
    return 0;
  }
  for (const poster of POSTERS) {
    const format = POSTER_FORMATS[poster.placement];
    const [desktop, mobile] = await Promise.all([
      storePosterImage(storage, await art(poster.motif, format.desktop), format.desktop),
      storePosterImage(storage, await art(poster.motif, format.mobile), format.mobile),
    ]);
    const category = poster.category
      ? await db.category.findUnique({ where: { slug: poster.category }, select: { id: true } })
      : null;
    await db.poster.create({
      data: {
        placement: poster.placement,
        categoryId: category?.id ?? null,
        headline: poster.headline,
        subtext: poster.subtext ?? null,
        ctaLabel: poster.cta?.label ?? null,
        ctaHref: poster.cta?.href ?? null,
        desktopImageKey: desktop.storageKey,
        mobileImageKey: mobile.storageKey,
        altText: poster.alt,
        imageStatus: "READY",
        priority: poster.priority,
        isEnabled: true,
      },
    });
  }
  log(`Created ${String(POSTERS.length)} posters.`);
  return POSTERS.length;
}

const REVIEWERS = [
  { email: "demo.reviewer1@example.com", phone: "+447700900101", fullName: "Priya Shah" },
  { email: "demo.reviewer2@example.com", phone: "+447700900102", fullName: "Tom O'Neill" },
  { email: "demo.reviewer3@example.com", phone: "+447700900103", fullName: "Siân Evans" },
];

const REVIEWS: {
  product: string;
  reviewer: number;
  rating: number;
  title: string;
  body: string;
  verified: boolean;
}[] = [
  {
    product: "lenovo-legion-5-gaming-laptop",
    reviewer: 0,
    rating: 5,
    title: "Fast, cool and quieter than I expected",
    body: "Runs everything I play at high settings. The fans only get loud under heavy load.",
    verified: true,
  },
  {
    product: "lenovo-legion-5-gaming-laptop",
    reviewer: 1,
    rating: 4,
    title: "Great screen, heavy to carry",
    body: "Brilliant for gaming at home. It is a bit heavy for carrying around every day.",
    verified: true,
  },
  {
    product: "lenovo-legion-5-gaming-laptop",
    reviewer: 2,
    rating: 5,
    title: "Worth the upgrade",
    body: "Moved from a five-year-old laptop and the difference is huge.",
    verified: false,
  },
  {
    product: "logitech-mx-master-3s-mouse",
    reviewer: 1,
    rating: 5,
    title: "Best mouse I have owned",
    body: "Comfortable for long days and the quiet clicks are a nice touch.",
    verified: true,
  },
  {
    product: "samsung-990-pro-nvme-ssd",
    reviewer: 2,
    rating: 4,
    title: "Very quick",
    body: "Boot times dropped noticeably. Runs warm without a heatsink.",
    verified: true,
  },
];

export async function seedReviews(
  db: PrismaClient,
  log: (message: string) => void,
): Promise<number> {
  if ((await db.review.count()) > 0) {
    log("Reviews already present.");
    return 0;
  }
  const reviewerIds: string[] = [];
  for (const reviewer of REVIEWERS) {
    const user = await db.user.upsert({
      where: { email: reviewer.email },
      create: {
        ...reviewer,
        passwordHash: await hashPassword(generateToken()),
        emailVerifiedAt: new Date(),
      },
      update: {},
      select: { id: true },
    });
    reviewerIds.push(user.id);
  }
  let created = 0;
  for (const review of REVIEWS) {
    const product = await db.product.findUnique({
      where: { slug: review.product },
      select: { id: true },
    });
    const userId = reviewerIds[review.reviewer];
    if (!product || userId === undefined) continue;
    await db.review.create({
      data: {
        productId: product.id,
        userId,
        rating: review.rating,
        title: review.title,
        body: review.body,
        status: "APPROVED",
        isVerifiedPurchase: review.verified,
      },
    });
    created += 1;
  }
  // Products keep a denormalised rating for sorting; recompute it from approved reviews.
  await db.$executeRaw`
    UPDATE products p
    SET rating_count = r.count, rating_total = r.total
    FROM (
      SELECT product_id, count(*)::int AS count, sum(rating)::int AS total
      FROM reviews WHERE status = 'APPROVED' GROUP BY product_id
    ) r
    WHERE p.id = r.product_id`;
  log(`Created ${String(created)} reviews.`);
  return created;
}
