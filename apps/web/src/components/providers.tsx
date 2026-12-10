"use client";

/** Client-side state shared by the whole storefront: API client, query cache and cart UI. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { CartNotice } from "@icon/shared/cart";
import { ApiRequestError, createBrowserApi } from "../lib/browser-api";
import type { BrowserApi } from "../lib/browser-api";

const ApiContext = createContext<BrowserApi | null>(null);

export function useApi(): BrowserApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi must be used inside <Providers>");
  return api;
}

interface CartUi {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Messages from the last cart change, shown once in the mini cart. */
  notices: CartNotice[];
  setNotices: (notices: CartNotice[]) => void;
}

const CartUiContext = createContext<CartUi | null>(null);

export function useCartUi(): CartUi {
  const ui = useContext(CartUiContext);
  if (!ui) throw new Error("useCartUi must be used inside <Providers>");
  return ui;
}

export function Providers({ apiUrl, children }: { apiUrl: string; children: ReactNode }) {
  const api = useMemo(() => createBrowserApi(apiUrl), [apiUrl]);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: true,
            // Client errors (401, 404) will not fix themselves; network blips might.
            retry: (count, error) =>
              count < 2 &&
              !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
          },
        },
      }),
  );
  const [open, setOpen] = useState(false);
  const [notices, setNotices] = useState<CartNotice[]>([]);
  const cartUi = useMemo(() => ({ open, setOpen, notices, setNotices }), [open, notices]);

  return (
    <ApiContext.Provider value={api}>
      <QueryClientProvider client={queryClient}>
        <CartUiContext.Provider value={cartUi}>{children}</CartUiContext.Provider>
      </QueryClientProvider>
    </ApiContext.Provider>
  );
}
