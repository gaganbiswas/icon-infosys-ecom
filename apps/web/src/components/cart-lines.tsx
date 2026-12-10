"use client";

import type { CartLine } from "@icon/shared/cart";
import { formatMoney } from "@icon/shared/money";
import { Minus, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCartChange } from "../lib/hooks";
import { ProductImage } from "./picture";
import { Price } from "./price";

/** Cart lines with thumb-sized quantity steppers (§17). Prices always come from the server. */
export function CartLines({ lines, onNavigate }: { lines: CartLine[]; onNavigate?: () => void }) {
  return (
    <ul className="divide-y divide-neutral-200">
      {lines.map((line) => (
        <CartLineItem key={line.variantId} line={line} onNavigate={onNavigate} />
      ))}
    </ul>
  );
}

function CartLineItem({
  line,
  onNavigate,
}: {
  line: CartLine;
  onNavigate: (() => void) | undefined;
}) {
  const change = useCartChange();
  const busy = change.isPending;
  const unavailable = line.status === "UNAVAILABLE";
  const label = `${line.productName}${line.variantName ? `, ${line.variantName}` : ""}`;

  return (
    <li className="flex gap-3 py-4" aria-busy={busy}>
      <Link
        href={`/p/${line.slug}`}
        onClick={onNavigate}
        className="h-20 w-20 flex-none rounded-md bg-neutral-50 p-1.5"
        tabIndex={-1}
        aria-hidden="true"
      >
        <ProductImage image={line.image} sizes="80px" className="h-full w-full object-contain" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link
          href={`/p/${line.slug}`}
          onClick={onNavigate}
          className="line-clamp-2 font-medium leading-snug hover:underline"
        >
          {line.productName}
        </Link>
        {line.variantName && <p className="t-small text-neutral-600">{line.variantName}</p>}
        <Price price={line.unitPrice} was={line.compareAtPrice} size="sm" />
        {unavailable ? (
          <p className="t-small font-medium text-error">
            No longer available. Remove it to continue.
          </p>
        ) : (
          line.status === "LIMITED" && (
            <p className="t-small font-medium text-warning">
              Only {line.maxQuantity} left. Your total counts {line.maxQuantity}.
            </p>
          )
        )}
        <div className="mt-1 flex items-center justify-between gap-2">
          {unavailable ? (
            <span />
          ) : (
            <div
              className="flex items-center rounded-md border border-neutral-300"
              role="group"
              aria-label={`Quantity of ${label}`}
            >
              <button
                type="button"
                className="icon-btn"
                disabled={busy || line.quantity <= 1}
                onClick={() => {
                  change.mutate({
                    kind: "set",
                    variantId: line.variantId,
                    quantity: line.quantity - 1,
                  });
                }}
                aria-label={`Remove one ${label}`}
              >
                <Minus size={18} aria-hidden="true" />
              </button>
              <output
                className="w-8 text-center font-semibold tabular-nums"
                aria-live="polite"
                aria-label={`Quantity of ${label}`}
              >
                {line.quantity}
              </output>
              <button
                type="button"
                className="icon-btn"
                disabled={busy || line.quantity >= line.maxQuantity}
                onClick={() => {
                  change.mutate({
                    kind: "set",
                    variantId: line.variantId,
                    quantity: line.quantity + 1,
                  });
                }}
                aria-label={`Add one more ${label}`}
              >
                <Plus size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            className="icon-btn text-neutral-700"
            disabled={busy}
            onClick={() => {
              change.mutate({ kind: "remove", variantId: line.variantId });
            }}
            aria-label={`Remove ${label} from cart`}
          >
            <Trash2 size={20} aria-hidden="true" />
          </button>
        </div>
        {!unavailable && line.quantity > 1 && (
          <p className="t-small text-neutral-600">Line total {formatMoney(line.lineTotal)}</p>
        )}
        {change.isError && (
          <p className="t-small text-error" role="alert">
            {change.error.message}
          </p>
        )}
      </div>
    </li>
  );
}
