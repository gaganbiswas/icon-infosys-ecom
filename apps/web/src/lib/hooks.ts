"use client";

/** Data hooks for the signed-in customer, the cart and the wishlist (all live, never cached). */
import { sessionResponseSchema } from "@icon/shared/auth";
import type { SessionUser } from "@icon/shared/auth";
import { cartResponseSchema, wishlistResponseSchema } from "@icon/shared/cart";
import type { CartResponse, WishlistResponse } from "@icon/shared/cart";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi, useCartUi } from "../components/providers";
import { ApiRequestError } from "./browser-api";

export const SESSION_KEY = ["session"] as const;
export const CART_KEY = ["cart"] as const;
export const WISHLIST_KEY = ["wishlist"] as const;

export function useSession() {
  const api = useApi();
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<SessionUser | null> => {
      try {
        return (await api.request("GET", "/v1/auth/session", sessionResponseSchema)).user;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

export function useCart() {
  const api = useApi();
  const { setNotices } = useCartUi();
  return useQuery({
    queryKey: CART_KEY,
    queryFn: async (): Promise<CartResponse> => {
      const cart = await api.request("GET", "/v1/cart", cartResponseSchema);
      // Merge notices after signing in arrive on a read.
      if (cart.notices.length > 0) setNotices(cart.notices);
      return cart;
    },
  });
}

export type CartChange =
  | { kind: "add"; variantId: string; quantity: number }
  | { kind: "set"; variantId: string; quantity: number }
  | { kind: "remove"; variantId: string };

export function useCartChange() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { setNotices } = useCartUi();
  return useMutation({
    mutationFn: (change: CartChange): Promise<CartResponse> => {
      switch (change.kind) {
        case "add":
          return api.request("POST", "/v1/cart/items", cartResponseSchema, {
            variantId: change.variantId,
            quantity: change.quantity,
          });
        case "set":
          return api.request("PUT", `/v1/cart/items/${change.variantId}`, cartResponseSchema, {
            quantity: change.quantity,
          });
        case "remove":
          return api.request("DELETE", `/v1/cart/items/${change.variantId}`, cartResponseSchema);
      }
    },
    onSuccess: (cart) => {
      queryClient.setQueryData(CART_KEY, cart);
      setNotices(cart.notices);
    },
    onError: async () => {
      // The cart may have changed elsewhere; show the truth.
      await queryClient.invalidateQueries({ queryKey: CART_KEY });
    },
  });
}

export function useWishlist(enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: WISHLIST_KEY,
    queryFn: () => api.request("GET", "/v1/wishlist", wishlistResponseSchema),
    enabled,
  });
}

export function useWishlistChange() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: {
      variantId: string;
      on: boolean;
      notifyWhenInStock?: boolean;
    }): Promise<WishlistResponse> =>
      change.on
        ? api.request("PUT", `/v1/wishlist/items/${change.variantId}`, wishlistResponseSchema, {
            notifyWhenInStock: change.notifyWhenInStock ?? false,
          })
        : api.request("DELETE", `/v1/wishlist/items/${change.variantId}`, wishlistResponseSchema),
    onSuccess: (list) => {
      queryClient.setQueryData(WISHLIST_KEY, list);
    },
  });
}

/** After signing in or out: new CSRF binding, and everything personal is read again. */
export function useSessionChanged() {
  const api = useApi();
  const queryClient = useQueryClient();
  return async () => {
    api.resetCsrf();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: SESSION_KEY }),
      queryClient.invalidateQueries({ queryKey: CART_KEY }),
      queryClient.resetQueries({ queryKey: WISHLIST_KEY }),
    ]);
  };
}
