import type { Money } from "@icon/shared/catalog";
import { formatPrice, savingPercent } from "@icon/shared/money";

/**
 * A price including GST. A reduced price shows the old one struck through and, for screen
 * readers, says so in words.
 */
export function Price({
  price,
  was,
  from = false,
  size = "md",
}: {
  price: Money;
  was?: Money | null;
  /** "From ₹…" when variants cost different amounts. */
  from?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const saving = savingPercent(price, was ?? null);
  const text =
    size === "lg"
      ? "text-[2rem] leading-none"
      : size === "md"
        ? "text-xl leading-tight"
        : "text-lg leading-tight";
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {from && <span className="t-small text-neutral-600">From</span>}
      <span className={`t-price ${text} ${saving > 0 ? "text-secondary" : "text-neutral-900"}`}>
        {formatPrice(price)}
      </span>
      {saving > 0 && was && (
        <>
          <span className="t-small text-neutral-600">
            <span className="sr-only">was </span>
            <s>{formatPrice(was)}</s>
          </span>
          <span className="t-small font-semibold text-secondary">Save {saving}%</span>
        </>
      )}
    </div>
  );
}
