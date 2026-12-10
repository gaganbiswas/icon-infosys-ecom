"use client";

/** Slide-over cart (§17), opened from the header or after adding something. */
import { formatMoney } from "@icon/shared/money";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import Link from "next/link";
import { useCart } from "../lib/hooks";
import { CartLines } from "./cart-lines";
import { CartNotices } from "./cart-notices";
import { useCartUi } from "./providers";

export function MiniCart() {
  const { open, setOpen } = useCartUi();
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="anim-right fixed inset-y-0 right-0 z-50 flex w-[min(26rem,100vw)] flex-col bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl outline-none"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-2">
            <Dialog.Title className="t-subheading">Your cart</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label="Close cart">
              <X size={22} aria-hidden="true" />
            </Dialog.Close>
          </div>
          {open && (
            <MiniCartBody
              onClose={() => {
                setOpen(false);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MiniCartBody({ onClose }: { onClose: () => void }) {
  const cart = useCart();
  if (cart.isPending) return <p className="px-4 py-6 text-neutral-700">Loading your cart…</p>;
  if (cart.isError) {
    return (
      <p className="px-4 py-6 text-neutral-700" role="alert">
        {cart.error.message}
      </p>
    );
  }
  const { items, subtotal, itemCount } = cart.data;
  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-4 px-4 py-8">
        <CartNotices />
        <p className="text-neutral-700">Your cart is empty.</p>
        <button type="button" onClick={onClose} className="btn btn-outline self-start">
          Continue shopping
        </button>
      </div>
    );
  }
  return (
    <>
      <div className="flex-1 overflow-y-auto px-4">
        <CartNotices />
        <CartLines lines={items} onNavigate={onClose} />
      </div>
      <div className="border-t border-neutral-200 px-4 py-4">
        <div className="flex items-baseline justify-between">
          <span>
            Subtotal ({itemCount} {itemCount === 1 ? "item" : "items"})
          </span>
          <span className="t-price text-xl">{formatMoney(subtotal)}</span>
        </div>
        <p className="t-small mb-3 text-neutral-600">
          Including GST. Delivery is worked out at checkout.
        </p>
        <Link href="/cart" onClick={onClose} className="btn btn-primary w-full">
          View cart
        </Link>
      </div>
    </>
  );
}
