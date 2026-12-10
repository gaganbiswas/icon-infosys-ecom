"use client";

/**
 * The interactive top of the product page: gallery, variant choice, quantity, add to cart,
 * wishlist and compare, with a sticky add-to-cart bar on phones once the main button scrolls away
 * (§17). Prices and stock shown here are the page's; the server checks both again on add (§5.5).
 */
import { MAX_LINE_QUANTITY } from "@icon/shared/cart";
import { COMPARE_MAX } from "@icon/shared/catalog";
import type { ProductDetail } from "@icon/shared/catalog";
import { CheckCircle2, Heart, Minus, Plus, Scale } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { addToCompare, rememberViewed, useCompareList } from "../../lib/device-lists";
import { useCartChange, useSession, useWishlist, useWishlistChange } from "../../lib/hooks";
import { Price } from "../price";
import { useCartUi } from "../providers";
import { Gallery } from "./gallery";

type Variant = ProductDetail["variants"][number];

function maxQuantity(variant: Variant): number {
  return Math.min(
    MAX_LINE_QUANTITY,
    variant.maxPerOrder ?? MAX_LINE_QUANTITY,
    variant.stock.status === "OUT_OF_STOCK" ? 0 : (variant.stock.quantity ?? MAX_LINE_QUANTITY),
  );
}

function StockLine({ variant, digital }: { variant: Variant; digital: boolean }) {
  if (variant.stock.status === "OUT_OF_STOCK") {
    return <p className="font-semibold text-neutral-700">Out of stock</p>;
  }
  return (
    <p className="flex items-center gap-2 font-semibold text-success">
      <CheckCircle2 size={18} aria-hidden="true" />
      {variant.stock.status === "LOW_STOCK" && variant.stock.quantity !== null
        ? `Only ${String(variant.stock.quantity)} left`
        : "In stock"}
      {digital && (
        <span className="font-normal text-neutral-700">: licence key by email after payment</span>
      )}
    </p>
  );
}

export function ProductView({ product, summary }: { product: ProductDetail; summary: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get("variant");
  // A click shows its option at once; the address catches up a moment later. When the address
  // changes for another reason (a link to another option), it wins again.
  const [choice, setChoice] = useState<string | null>(null);
  const [seenRequested, setSeenRequested] = useState(requested);
  if (requested !== seenRequested) {
    setSeenRequested(requested);
    setChoice(null);
  }
  const firstBuyable =
    product.variants.find((v) => v.stock.status !== "OUT_OF_STOCK") ?? product.variants[0];
  const variant = product.variants.find((v) => v.id === (choice ?? requested)) ?? firstBuyable;

  useEffect(() => {
    rememberViewed(product.slug);
  }, [product.slug]);

  const images = useMemo(() => {
    if (!variant) return product.images;
    const own = product.images.filter(
      (image) => image.variantId === null || image.variantId === variant.id,
    );
    return own.length > 0 ? own : product.images;
  }, [product.images, variant]);

  function choose(id: string) {
    setChoice(id);
    const next = new URLSearchParams(searchParams.toString());
    next.set("variant", id);
    // The page already holds every option, so only the address changes: no server round trip.
    // Next.js keeps useSearchParams in step with the History API.
    window.history.replaceState(window.history.state, "", `${pathname}?${next.toString()}`);
  }

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12">
      <div className="lg:sticky lg:top-32 lg:self-start">
        <Gallery images={images} productName={product.name} />
      </div>
      <div className="mt-6 flex flex-col gap-5 lg:mt-0">
        {summary}
        {/* A new variant starts a fresh buy box: quantity 1, no old errors. */}
        {variant && (
          <BuyBox key={variant.id} product={product} variant={variant} onChoose={choose} />
        )}
      </div>
    </div>
  );
}

function BuyBox({
  product,
  variant,
  onChoose,
}: {
  product: ProductDetail;
  variant: Variant;
  onChoose: (id: string) => void;
}) {
  const id = useId();
  const cart = useCartChange();
  const { setOpen } = useCartUi();
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const [showSticky, setShowSticky] = useState(false);
  const max = maxQuantity(variant);
  const soldOut = max === 0;

  useEffect(() => {
    const button = mainButton.current;
    if (!button) return;
    const observer = new IntersectionObserver(([entry]) => {
      // Only once the button has scrolled up out of view, not before reaching it.
      setShowSticky(entry ? !entry.isIntersecting && entry.boundingClientRect.top < 0 : false);
    });
    observer.observe(button);
    return () => {
      observer.disconnect();
    };
  }, []);

  function add() {
    setError(null);
    cart.mutate(
      { kind: "add", variantId: variant.id, quantity },
      {
        onSuccess: () => {
          setOpen(true);
        },
        onError: (failure) => {
          setError(failure.message);
        },
      },
    );
  }

  const addLabel = soldOut ? "Out of stock" : cart.isPending ? "Adding…" : "Add to cart";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Price price={variant.price} was={variant.compareAtPrice} size="lg" />
        <p className="mt-1 t-small text-neutral-600">Including GST</p>
      </div>

      {product.variants.length > 1 && (
        <fieldset>
          <legend className="mb-2 font-semibold">Choose an option</legend>
          <div className="flex flex-col gap-2">
            {product.variants.map((option) => {
              const out = option.stock.status === "OUT_OF_STOCK";
              const checked = option.id === variant.id;
              return (
                <label
                  key={option.id}
                  className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 ${checked ? "border-primary ring-1 ring-primary" : "border-neutral-300 hover:border-neutral-500"}`}
                >
                  <input
                    type="radio"
                    name={`${id}-variant`}
                    value={option.id}
                    checked={checked}
                    onChange={() => {
                      onChoose(option.id);
                    }}
                    className="h-5 w-5 accent-primary"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium">{option.name}</span>
                    <Price price={option.price} was={option.compareAtPrice} size="sm" />
                    {out && <span className="t-small text-neutral-600">Out of stock</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <StockLine variant={variant} digital={product.type === "DIGITAL"} />

      <div className="flex flex-wrap items-stretch gap-3">
        {!soldOut && (
          <div
            className="flex items-center rounded-md border border-neutral-300"
            role="group"
            aria-label="Quantity"
          >
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setQuantity((q) => Math.max(1, q - 1));
              }}
              disabled={quantity <= 1}
              aria-label="Decrease quantity"
            >
              <Minus size={18} aria-hidden="true" />
            </button>
            <output
              className="w-8 text-center font-semibold tabular-nums"
              aria-live="polite"
              aria-label="Quantity"
            >
              {quantity}
            </output>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setQuantity((q) => Math.min(max, q + 1));
              }}
              disabled={quantity >= max}
              aria-label="Increase quantity"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
        )}
        <button
          ref={mainButton}
          type="button"
          className="btn btn-primary min-w-48 flex-1"
          onClick={add}
          disabled={soldOut || cart.isPending}
        >
          {addLabel}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {variant.maxPerOrder !== null && variant.maxPerOrder < MAX_LINE_QUANTITY && (
        <p className="t-small text-neutral-600">Limit {variant.maxPerOrder} per order.</p>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <WishlistToggle product={product} variant={variant} />
        <CompareToggle product={product} />
      </div>

      {showSticky && !soldOut && (
        <div className="anim-sheet fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate t-small text-neutral-700">
                {product.variants.length > 1 ? variant.name : product.name}
              </p>
              <Price price={variant.price} was={variant.compareAtPrice} size="sm" />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={add}
              disabled={cart.isPending}
            >
              {addLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function WishlistToggle({ product, variant }: { product: ProductDetail; variant: Variant }) {
  const session = useSession();
  const signedIn = Boolean(session.data);
  const list = useWishlist(signedIn);
  const change = useWishlistChange();
  const saved = list.data?.items.some((item) => item.variantId === variant.id) ?? false;
  const soldOut = variant.stock.status === "OUT_OF_STOCK";

  if (!signedIn) {
    return (
      <Link
        href={`/sign-in?next=${encodeURIComponent(`/p/${product.slug}`)}`}
        className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline"
      >
        <Heart size={20} aria-hidden="true" />
        Sign in to save to your wishlist
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        change.mutate({ variantId: variant.id, on: !saved, notifyWhenInStock: soldOut });
      }}
      disabled={change.isPending || list.isPending}
      aria-pressed={saved}
      className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline"
    >
      <Heart size={20} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
      {saved
        ? "Saved to wishlist"
        : soldOut
          ? "Save and tell me when it's back"
          : "Save to wishlist"}
    </button>
  );
}

function CompareToggle({ product }: { product: ProductDetail }) {
  const list = useCompareList();
  const [message, setMessage] = useState<string | null>(null);
  const category = product.breadcrumbs.at(-1);
  if (!category) return null;
  const included = list.some((item) => item.id === product.id);

  if (included) {
    return (
      <Link
        href="/compare"
        className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline"
      >
        <Scale size={20} aria-hidden="true" />
        Compare ({list.length})
      </Link>
    );
  }
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => {
          const result = addToCompare({
            id: product.id,
            slug: product.slug,
            name: product.name,
            category: category.slug,
          });
          setMessage(
            result === "full"
              ? `You can compare up to ${String(COMPARE_MAX)} products. Remove one first.`
              : result === "replaced"
                ? `Started a new comparison of ${category.name}.`
                : null,
          );
        }}
        className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline"
      >
        <Scale size={20} aria-hidden="true" />
        Add to compare
      </button>
      {message && (
        <p role="status" className="t-small text-neutral-700">
          {message}
        </p>
      )}
    </div>
  );
}
