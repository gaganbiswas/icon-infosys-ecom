import type { ReviewPage } from "@icon/shared/catalog";
import { Rating } from "../rating";
import { ReviewList } from "./review-list";

/** Rating summary with the spread of star ratings, then the newest reviews (§5.3). */
export function Reviews({ slug, page }: { slug: string; page: ReviewPage }) {
  const { summary } = page;
  const total = summary.distribution.reduce((sum, n) => sum + n, 0);
  return (
    <section aria-labelledby="reviews-heading" id="reviews" className="scroll-mt-28">
      <h2 id="reviews-heading" className="t-heading">
        Customer reviews
      </h2>
      {summary.count === 0 ? (
        <p className="mt-3 text-neutral-700">No reviews yet.</p>
      ) : (
        <div className="mt-4 grid gap-8 md:grid-cols-[16rem_1fr]">
          <div>
            <p className="t-price text-[2.625rem] leading-none">{summary.average?.toFixed(1)}</p>
            <div className="mt-2">
              <Rating average={summary.average} count={summary.count} />
            </div>
            <dl className="mt-4 flex flex-col gap-1.5">
              {[5, 4, 3, 2, 1].map((stars) => {
                const n = summary.distribution[stars - 1] ?? 0;
                const share = total > 0 ? Math.round((n / total) * 100) : 0;
                return (
                  <div key={stars} className="flex items-center gap-2 t-small">
                    <dt className="w-12 flex-none">{stars} star</dt>
                    <dd className="flex flex-1 items-center gap-2">
                      <span
                        className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-200"
                        aria-hidden="true"
                      >
                        <span
                          className="block h-full rounded-full bg-secondary-logo"
                          style={{ width: `${String(share)}%` }}
                        />
                      </span>
                      <span className="w-8 text-right tabular-nums">
                        {n}
                        <span className="sr-only"> {n === 1 ? "review" : "reviews"}</span>
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <ReviewList slug={slug} first={page.items} nextCursor={page.nextCursor} />
        </div>
      )}
    </section>
  );
}
