"use client";

import { reviewPageSchema } from "@icon/shared/catalog";
import type { Review } from "@icon/shared/catalog";
import { BadgeCheck } from "lucide-react";
import { useState } from "react";
import { formatDate } from "../../lib/dates";
import { Rating } from "../rating";
import { useApi } from "../providers";

export function ReviewList({
  slug,
  first,
  nextCursor,
}: {
  slug: string;
  first: Review[];
  nextCursor: string | null;
}) {
  const api = useApi();
  const [items, setItems] = useState(first);
  const [cursor, setCursor] = useState(nextCursor);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function more() {
    if (cursor === null) return;
    setLoading(true);
    try {
      const page = await api.request(
        "GET",
        `/v1/catalog/products/${encodeURIComponent(slug)}/reviews?cursor=${encodeURIComponent(cursor)}`,
        reviewPageSchema,
      );
      setItems((previous) => [
        ...previous,
        ...page.items.filter((r) => !previous.some((p) => p.id === r.id)),
      ]);
      setCursor(page.nextCursor);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <ul className="divide-y divide-neutral-200">
        {items.map((review) => (
          <li key={review.id} className="py-5 first:pt-0">
            <Rating average={review.rating} count={1} size={16} starsOnly />
            {review.title && <h3 className="mt-2 font-semibold">{review.title}</h3>}
            {review.body && (
              <p className="mt-1 whitespace-pre-line text-neutral-800">{review.body}</p>
            )}
            <p className="mt-2 flex flex-wrap items-center gap-x-3 t-small text-neutral-600">
              <span>{review.author}</span>
              <time dateTime={review.createdAt}>{formatDate(review.createdAt)}</time>
              {review.verifiedPurchase && (
                <span className="inline-flex items-center gap-1 font-medium text-success">
                  <BadgeCheck size={16} aria-hidden="true" />
                  Verified purchase
                </span>
              )}
            </p>
          </li>
        ))}
      </ul>
      {failed && <p className="text-error">More reviews could not be loaded.</p>}
      {cursor !== null && (
        <button
          type="button"
          className="btn btn-outline mt-4"
          onClick={() => void more()}
          disabled={loading}
        >
          {loading ? "Loading…" : "Show more reviews"}
        </button>
      )}
    </div>
  );
}
