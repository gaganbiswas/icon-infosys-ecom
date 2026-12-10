"use client";

import type { WishlistItem } from "@icon/shared/cart";
import { BellRing, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useCartChange, useSession, useWishlist, useWishlistChange } from "../lib/hooks";
import { ProductImage } from "./picture";
import { Price } from "./price";
import { useCartUi } from "./providers";

/** Saved products (§5.5), with back-in-stock alerts for ones that are sold out. */
export function WishlistPage() {
  const session = useSession();
  const signedIn = Boolean(session.data);
  const list = useWishlist(signedIn);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6">
      <h1 className="t-display">Your wishlist</h1>
      {session.isPending && <p className="mt-6 text-neutral-700">Loading…</p>}
      {!session.isPending && !signedIn && (
        <div className="mt-6">
          <p className="text-lg text-neutral-700">Sign in to see the products you have saved.</p>
          <Link href="/sign-in?next=%2Fwishlist" className="btn btn-primary mt-4">
            Sign in
          </Link>
        </div>
      )}
      {list.isError && (
        <p className="mt-6 text-error" role="alert">
          {list.error.message}
        </p>
      )}
      {list.data?.items.length === 0 && (
        <div className="mt-6">
          <p className="text-lg text-neutral-700">
            Nothing saved yet. Tap “Save to wishlist” on any product to keep it here.
          </p>
          <Link href="/" className="btn btn-outline mt-4">
            Browse products
          </Link>
        </div>
      )}
      {list.data !== undefined && list.data.items.length > 0 && (
        <ul className="mt-6 divide-y divide-neutral-200">
          {list.data.items.map((item) => (
            <WishlistRow key={item.variantId} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function WishlistRow({ item }: { item: WishlistItem }) {
  const change = useWishlistChange();
  const cart = useCartChange();
  const { setOpen } = useCartUi();
  const [error, setError] = useState<string | null>(null);
  const label = item.variantName ? `${item.productName}, ${item.variantName}` : item.productName;

  return (
    <li className="flex gap-4 py-5">
      <div className="h-24 w-24 flex-none rounded-md bg-neutral-50 p-2">
        <ProductImage image={item.image} sizes="96px" className="h-full w-full object-contain" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {item.available ? (
          <Link
            href={`/p/${item.slug}?variant=${item.variantId}`}
            className="font-medium leading-snug hover:underline"
          >
            {item.productName}
          </Link>
        ) : (
          <p className="font-medium leading-snug">{item.productName}</p>
        )}
        {item.variantName && <p className="t-small text-neutral-600">{item.variantName}</p>}
        <Price price={item.price} was={item.compareAtPrice} size="sm" />
        {!item.available ? (
          <p className="t-small text-neutral-700">No longer sold.</p>
        ) : item.inStock ? (
          <button
            type="button"
            className="btn btn-primary mt-1 self-start"
            disabled={cart.isPending}
            onClick={() => {
              setError(null);
              cart.mutate(
                { kind: "add", variantId: item.variantId, quantity: 1 },
                {
                  onSuccess: () => {
                    setOpen(true);
                  },
                  onError: (failure) => {
                    setError(failure.message);
                  },
                },
              );
            }}
          >
            Add to cart
          </button>
        ) : (
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              checked={item.notifyWhenInStock}
              disabled={change.isPending}
              onChange={(event) => {
                change.mutate({
                  variantId: item.variantId,
                  on: true,
                  notifyWhenInStock: event.target.checked,
                });
              }}
            />
            <span className="flex items-center gap-2">
              <BellRing size={18} aria-hidden="true" />
              Email me when it is back in stock
            </span>
          </label>
        )}
        {error && (
          <p className="t-small text-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        className="icon-btn self-start text-neutral-700"
        disabled={change.isPending}
        onClick={() => {
          change.mutate({ variantId: item.variantId, on: false });
        }}
        aria-label={`Remove ${label} from wishlist`}
      >
        <Trash2 size={20} aria-hidden="true" />
      </button>
    </li>
  );
}
