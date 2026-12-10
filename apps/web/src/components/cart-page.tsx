"use client";

import { formatMoney } from "@icon/shared/money";
import Link from "next/link";
import { useCart } from "../lib/hooks";
import { CartLines } from "./cart-lines";
import { CartNotices } from "./cart-notices";

/** The full cart (§5.5): lines, server-calculated subtotal, and what changed since last time. */
export function CartPage() {
  const cart = useCart();
  return (
    <div className="mx-auto max-w-5xl px-4 pt-6">
      <h1 className="t-display">Your cart</h1>
      {cart.isPending && <p className="mt-6 text-neutral-700">Loading your cart…</p>}
      {cart.isError && (
        <p className="mt-6 text-error" role="alert">
          {cart.error.message}
        </p>
      )}
      {cart.data?.items.length === 0 && (
        <div className="mt-6">
          <CartNotices />
          <p className="text-lg text-neutral-700">Your cart is empty.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/" className="btn btn-primary">
              Start shopping
            </Link>
            <Link href="/deals" className="btn btn-outline">
              See deals
            </Link>
          </div>
        </div>
      )}
      {cart.data !== undefined && cart.data.items.length > 0 && (
        <div className="mt-6 lg:grid lg:grid-cols-[1fr_20rem] lg:gap-12">
          <div>
            <CartNotices />
            <CartLines lines={cart.data.items} />
          </div>
          <aside
            aria-label="Cart summary"
            className="mt-6 h-fit rounded-md bg-neutral-50 p-5 lg:sticky lg:top-32 lg:mt-0"
          >
            <div className="flex items-baseline justify-between gap-4">
              <span>
                Subtotal ({cart.data.itemCount} {cart.data.itemCount === 1 ? "item" : "items"})
              </span>
              <span className="t-price text-2xl">{formatMoney(cart.data.subtotal)}</span>
            </div>
            <p className="mt-1 t-small text-neutral-600">
              Including GST. Delivery and any coupon are added at checkout.
            </p>
            {cart.data.items.some((line) => line.status === "UNAVAILABLE") && (
              <p className="mt-3 t-small font-medium text-error">
                Remove the items that are no longer available to continue.
              </p>
            )}
            <p className="mt-4 t-small text-neutral-700">
              Checkout opens in the next release of the store.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
