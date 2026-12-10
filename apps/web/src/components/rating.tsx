import { Star } from "lucide-react";

/** Five stars, filled to the nearest half, with the numbers in words for screen readers. */
export function Rating({
  average,
  count,
  size = 16,
  starsOnly = false,
}: {
  average: number | null;
  count: number;
  size?: number;
  /** One review's stars: no average or count shown. */
  starsOnly?: boolean;
}) {
  if (average === null || count === 0) return null;
  const halves = Math.round(average * 2);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => {
          const fill = halves >= n * 2 ? 1 : halves === n * 2 - 1 ? 0.5 : 0;
          return (
            <span key={n} className="relative inline-flex" style={{ width: size, height: size }}>
              <Star
                size={size}
                className="absolute text-neutral-300"
                fill="currentColor"
                strokeWidth={0}
              />
              {fill > 0 && (
                <span
                  className="absolute inset-0 overflow-hidden"
                  style={{ width: fill === 1 ? size : size / 2 }}
                >
                  <Star
                    size={size}
                    className="text-secondary-logo"
                    fill="currentColor"
                    strokeWidth={0}
                  />
                </span>
              )}
            </span>
          );
        })}
      </span>
      {starsOnly ? (
        <span className="sr-only">Rated {average} out of 5</span>
      ) : (
        <span className="t-small text-neutral-700">
          <span className="sr-only">Rated </span>
          {average.toFixed(1)}
          <span className="sr-only"> out of 5 from</span> ({count}
          <span className="sr-only"> {count === 1 ? "review" : "reviews"}</span>)
        </span>
      )}
    </span>
  );
}
