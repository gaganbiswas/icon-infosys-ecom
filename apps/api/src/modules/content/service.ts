/**
 * Posters for the storefront (§5.9): enabled, processed, inside their schedule, and linking only
 * to storefront paths or allow-listed https hosts. A poster with a bad link is not shown at all
 * (§15.3). Times are compared in UTC, so BST/GMT changes need no special handling.
 */
import {
  MAX_POSTERS,
  POSTER_FORMATS,
  isSafePosterHref,
  posterListResponseSchema,
} from "@icon/shared/content";
import type { Poster, PosterListResponse, PosterQuery } from "@icon/shared/content";
import type { JsonCache } from "../../lib/cache.ts";
import { imageSources } from "../../lib/images.ts";
import type { ObjectStorage } from "../../lib/storage.ts";
import type { CatalogService } from "../catalog/service.ts";
import { notFound } from "../catalog/service.ts";
import type { ContentRepo } from "./repo.ts";

/** Short, so schedule boundaries take effect within a minute. */
export const POSTER_TTL_SECONDS = 60;

export interface ContentServiceDeps {
  repo: ContentRepo;
  catalog: Pick<CatalogService, "index">;
  cache: JsonCache;
  media: Pick<ObjectStorage, "publicUrl">;
  /** Hosts posters may link to over https, besides storefront paths. */
  allowedLinkHosts: readonly string[];
  now?: () => Date;
}

export function createContentService(deps: ContentServiceDeps) {
  const { repo, catalog, cache, media, allowedLinkHosts, now = () => new Date() } = deps;

  return {
    async posters(query: PosterQuery): Promise<PosterListResponse> {
      let categoryId: string | null = null;
      if (query.placement === "CATEGORY_BANNER") {
        const category = (await catalog.index()).categoryBySlug(query.category ?? "");
        if (!category) throw notFound();
        categoryId = category.id;
      }
      const key = `posters:${query.placement}:${categoryId ?? "all"}`;
      return cache.getOrLoad(key, POSTER_TTL_SECONDS, posterListResponseSchema, async () => {
        const format = POSTER_FORMATS[query.placement];
        // Read a few extra in case some are dropped for bad links.
        const rows = await repo.activePosters(query.placement, categoryId, now(), MAX_POSTERS * 2);
        const posters = rows.flatMap((row): Poster[] => {
          const hasCta = row.ctaLabel !== null && row.ctaHref !== null;
          if (hasCta && !isSafePosterHref(row.ctaHref ?? "", allowedLinkHosts)) return [];
          return [
            {
              id: row.id,
              placement: row.placement,
              headline: row.headline,
              subtext: row.subtext,
              cta: hasCta ? { label: row.ctaLabel ?? "", href: row.ctaHref ?? "" } : null,
              alt: row.altText,
              desktop: imageSources(media, { storageKey: row.desktopImageKey, ...format.desktop }),
              mobile: imageSources(media, { storageKey: row.mobileImageKey, ...format.mobile }),
            },
          ];
        });
        return { posters: posters.slice(0, MAX_POSTERS) };
      });
    },

    invalidate: () => cache.invalidateAll(),
  };
}

export type ContentService = ReturnType<typeof createContentService>;
