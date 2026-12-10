"use client";

import { Info } from "lucide-react";
import { useCartUi } from "./providers";

/** What the server changed in the cart (capped quantities, merged items), shown until dismissed. */
export function CartNotices() {
  const { notices, setNotices } = useCartUi();
  if (notices.length === 0) return null;
  return (
    <div role="status" className="my-3 flex gap-3 rounded-md border border-info/30 bg-info-50 p-3">
      <Info size={20} aria-hidden="true" className="mt-0.5 flex-none text-info" />
      <div className="flex-1">
        <ul className="flex flex-col gap-1">
          {notices.map((notice, index) => (
            <li key={`${notice.code}-${notice.variantId ?? ""}-${String(index)}`}>
              {notice.message}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            setNotices([]);
          }}
          className="mt-1 min-h-11 t-small font-semibold text-primary underline"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
