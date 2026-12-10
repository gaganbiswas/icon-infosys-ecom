/**
 * Product reviews on the storefront (§5.3): approved reviews only, newest first, with a rating
 * summary. Authors are shown as first name and initial, never a full name or email.
 */
import type { ReviewListQuery, ReviewPage } from "@icon/shared/catalog";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import type { CatalogService } from "../catalog/service.ts";
import type { ReviewPosition, ReviewRepo } from "./repo.ts";

const cursorSchema = z.strictObject({ v: z.literal(1), c: z.iso.datetime(), i: z.uuid() });

const invalidCursor = () =>
  new AppError(
    400,
    "INVALID_CURSOR",
    "This page link is no longer valid. Start from the first page.",
  );

export function encodeReviewCursor(position: ReviewPosition): string {
  return Buffer.from(
    JSON.stringify({ v: 1, c: position.createdAt.toISOString(), i: position.id }),
  ).toString("base64url");
}

export function decodeReviewCursor(cursor: string): ReviewPosition {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success) throw invalidCursor();
  return { createdAt: new Date(result.data.c), id: result.data.i };
}

/** "Anne-Marie O'Brien" → "Anne-Marie O."; a single name stays as it is. */
export function reviewAuthor(fullName: string | null | undefined): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return "A customer";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const initial = last === undefined ? "" : Array.from(last)[0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

export interface ReviewServiceDeps {
  repo: ReviewRepo;
  catalog: Pick<CatalogService, "visibleProductId">;
}

export function createReviewService({ repo, catalog }: ReviewServiceDeps) {
  return {
    async list(slug: string, query: ReviewListQuery): Promise<ReviewPage> {
      const productId = await catalog.visibleProductId(slug);
      const after = query.cursor === undefined ? undefined : decodeReviewCursor(query.cursor);
      const [rows, distribution] = await Promise.all([
        repo.approved(productId, after, query.limit + 1),
        repo.distribution(productId),
      ]);
      const page = rows.slice(0, query.limit);
      const last = page[page.length - 1];
      const counts = [1, 2, 3, 4, 5].map((rating) => distribution.get(rating) ?? 0);
      const count = counts.reduce((sum, n) => sum + n, 0);
      const total = counts.reduce((sum, n, i) => sum + n * (i + 1), 0);
      return {
        summary: {
          average: count > 0 ? Math.round((total / count) * 10) / 10 : null,
          count,
          distribution: counts,
        },
        items: page.map((row) => ({
          id: row.id,
          rating: row.rating,
          title: row.title,
          body: row.body,
          author: reviewAuthor(row.user?.fullName),
          verifiedPurchase: row.isVerifiedPurchase,
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor:
          rows.length > query.limit && last !== undefined ? encodeReviewCursor(last) : null,
      };
    },
  };
}

export type ReviewService = ReturnType<typeof createReviewService>;
