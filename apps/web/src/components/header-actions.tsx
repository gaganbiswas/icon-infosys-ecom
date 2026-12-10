"use client";

import type { CategoryNode } from "@icon/shared/catalog";
import { Heart, Menu, Search, ShoppingCart, User } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useCart, useSession } from "../lib/hooks";
import { NavDrawer } from "./nav-drawer";
import { useCartUi } from "./providers";
import { SearchOverlay } from "./search-overlay";

/** Opens the slide-in navigation (left of the logo). */
export function MenuButton({ categories }: { categories: CategoryNode[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        onClick={() => {
          setOpen(true);
        }}
        aria-label="Menu"
      >
        <Menu size={24} aria-hidden="true" />
      </button>
      <NavDrawer open={open} onOpenChange={setOpen} categories={categories} />
    </>
  );
}

/** Search, account and cart (right of the logo). */
export function HeaderTools() {
  const [searchOpen, setSearchOpen] = useState(false);
  const session = useSession();
  const cart = useCart();
  const { setOpen: openCart } = useCartUi();
  const count = cart.data?.itemCount ?? 0;
  const user = session.data ?? null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSearchOpen(true);
        }}
        className="icon-btn lg:w-80 lg:justify-start lg:gap-3 lg:border lg:border-neutral-300 lg:px-3 lg:text-neutral-600"
        aria-label="Search products"
      >
        <Search size={22} aria-hidden="true" />
        <span className="hidden lg:inline">Search laptops, parts, software…</span>
      </button>
      <SearchOverlay open={searchOpen} onOpenChange={setSearchOpen} />
      {user ? (
        <Link href="/wishlist" className="icon-btn" aria-label="Wishlist">
          <Heart size={22} aria-hidden="true" />
        </Link>
      ) : (
        <Link href="/sign-in" className="icon-btn" aria-label="Sign in">
          <User size={22} aria-hidden="true" />
        </Link>
      )}
      <button
        type="button"
        onClick={() => {
          openCart(true);
        }}
        className="icon-btn relative"
        aria-label={
          count > 0 ? `Cart, ${String(count)} ${count === 1 ? "item" : "items"}` : "Cart, empty"
        }
      >
        <ShoppingCart size={24} aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-secondary px-1 text-xs font-bold text-on-secondary tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
    </>
  );
}
