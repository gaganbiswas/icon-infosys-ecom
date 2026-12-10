/** The only layer of the content module that touches Prisma (§3). Storefront reads only. */
import type { PosterPlacement } from "@icon/shared/content";
import type { Database } from "../../plugins/clients.ts";

export const POSTER_SELECT = {
  id: true,
  placement: true,
  headline: true,
  subtext: true,
  ctaLabel: true,
  ctaHref: true,
  desktopImageKey: true,
  mobileImageKey: true,
  altText: true,
} as const;

export function createContentRepo(db: Database) {
  return {
    /** Enabled posters with processed images whose schedule includes `now`, best first. */
    activePosters(placement: PosterPlacement, categoryId: string | null, now: Date, take: number) {
      return db.poster.findMany({
        where: {
          placement,
          ...(placement === "CATEGORY_BANNER" ? { categoryId } : {}),
          isEnabled: true,
          imageStatus: "READY",
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        take,
        select: POSTER_SELECT,
      });
    },
  };
}

export type ContentRepo = ReturnType<typeof createContentRepo>;
