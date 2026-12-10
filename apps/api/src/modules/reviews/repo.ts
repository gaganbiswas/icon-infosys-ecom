/** The only layer of the reviews module that touches Prisma (§3). */
import type { Database } from "../../plugins/clients.ts";

export interface ReviewPosition {
  createdAt: Date;
  id: string;
}

export function createReviewRepo(db: Database) {
  return {
    /** Approved reviews, newest first, after `after`. */
    approved(productId: string, after: ReviewPosition | undefined, take: number) {
      return db.review.findMany({
        where: {
          productId,
          status: "APPROVED",
          ...(after
            ? {
                OR: [
                  { createdAt: { lt: after.createdAt } },
                  { createdAt: after.createdAt, id: { lt: after.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          isVerifiedPurchase: true,
          createdAt: true,
          user: { select: { fullName: true } },
        },
      });
    },

    /** Approved review counts by rating (1–5). */
    async distribution(productId: string): Promise<Map<number, number>> {
      const groups = await db.review.groupBy({
        by: ["rating"],
        where: { productId, status: "APPROVED" },
        _count: { _all: true },
      });
      return new Map(groups.map((group) => [group.rating, group._count._all]));
    },
  };
}

export type ReviewRepo = ReturnType<typeof createReviewRepo>;
