/**
 * Posters and banners (CLAUDE.md §5.9). Each placement has fixed image sizes: uploads are cropped
 * to them, so the storefront reserves exactly the right space (no layout shift, §5.12).
 */
import { z } from "zod";
import { slugSchema } from "./catalog.ts";

export const POSTER_PLACEMENTS = ["HOME_HERO", "CATEGORY_BANNER", "PROMO_STRIP"] as const;
export type PosterPlacement = (typeof POSTER_PLACEMENTS)[number];

export interface PosterFormat {
  width: number;
  height: number;
}

/**
 * Full-size dimensions of the stored desktop and mobile images, per placement. Widths stay within
 * the largest rendition the image pipeline makes (1920 px), so every size listed exists.
 */
export const POSTER_FORMATS: Record<
  PosterPlacement,
  { desktop: PosterFormat; mobile: PosterFormat }
> = {
  HOME_HERO: { desktop: { width: 1920, height: 640 }, mobile: { width: 1080, height: 1080 } },
  CATEGORY_BANNER: {
    desktop: { width: 1920, height: 384 },
    mobile: { width: 1080, height: 540 },
  },
  PROMO_STRIP: { desktop: { width: 1920, height: 160 }, mobile: { width: 1080, height: 240 } },
};

/** Most posters returned for one placement. */
export const MAX_POSTERS = 8;

export const posterQuerySchema = z
  .strictObject({
    placement: z.enum(POSTER_PLACEMENTS),
    /** Required for CATEGORY_BANNER, ignored otherwise. */
    category: slugSchema.optional(),
  })
  .refine((query) => query.placement !== "CATEGORY_BANNER" || query.category !== undefined, {
    error: "Category banners need a category",
    path: ["category"],
  });

export type PosterQuery = z.infer<typeof posterQuerySchema>;

/**
 * Where a poster may link (§5.9): a path on the storefront, or https on an allow-listed host.
 * Protocol-relative ("//evil.example"), backslash and scheme tricks are refused.
 */
export function isSafePosterHref(href: string, allowedHosts: readonly string[]): boolean {
  if (href.length === 0 || href.length > 500 || /[\s\\]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    allowedHosts.includes(url.hostname.toLowerCase())
  );
}

const posterImageSchema = z.object({
  src: z.string(),
  width: z.int(),
  height: z.int(),
  srcset: z.object({ avif: z.string(), webp: z.string() }),
});

export const posterSchema = z.object({
  id: z.uuid(),
  placement: z.enum(POSTER_PLACEMENTS),
  headline: z.string(),
  subtext: z.string().nullable(),
  cta: z.object({ label: z.string(), href: z.string() }).nullable(),
  alt: z.string(),
  desktop: posterImageSchema,
  mobile: posterImageSchema,
});

export const posterListResponseSchema = z.object({ posters: z.array(posterSchema) });

export type Poster = z.infer<typeof posterSchema>;
export type PosterListResponse = z.infer<typeof posterListResponseSchema>;
