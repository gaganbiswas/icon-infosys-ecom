"use client";

/**
 * Further pages of a listing, fetched in the browser with the API's cursor (§5.4). Loads by itself
 * as the visitor nears the end, with a button as the fallback and for keyboard users.
 */
import { productPageSchema } from "@icon/shared/catalog";
import type { ProductCard as Card } from "@icon/shared/catalog";
import { useEffect, useRef, useState } from "react";
import { ProductCard } from "../product-card";
import { useApi } from "../providers";

export function LoadMore({
  endpoint,
  query,
  firstCursor,
  shown,
  total,
}: {
  endpoint: string;
  /** The API query of the first page, without cursor. */
  query: string;
  firstCursor: string | null;
  shown: number;
  total: number;
}) {
  const api = useApi();
  const [items, setItems] = useState<Card[]>([]);
  const [cursor, setCursor] = useState(firstCursor);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  async function load() {
    if (busy.current || cursor === null) return;
    busy.current = true;
    setLoading(true);
    try {
      const separator = query ? "&" : "?";
      const page = await api.request(
        "GET",
        `${endpoint}${query}${separator}cursor=${encodeURIComponent(cursor)}`,
        productPageSchema.pick({ items: true, nextCursor: true }),
      );
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setCursor(page.nextCursor);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    const target = sentinel.current;
    if (!target || cursor === null || failed) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void load();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-observe when the cursor moves.
  }, [cursor, failed]);

  const count = shown + items.length;
  return (
    <>
      {items.length > 0 && (
        <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
          {items.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      )}
      <div ref={sentinel} className="mt-8 flex flex-col items-center gap-3">
        <p className="t-small text-neutral-700" aria-live="polite">
          Showing {count} of {total}
        </p>
        {failed && <p className="text-error">More products could not be loaded.</p>}
        {cursor !== null && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? "Loading…" : failed ? "Try again" : "Load more"}
          </button>
        )}
      </div>
    </>
  );
}
