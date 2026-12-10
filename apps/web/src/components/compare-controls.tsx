"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { clearCompare, removeFromCompare, useCompareList } from "../lib/device-lists";

/** /compare without ids: open the comparison saved on this device, or say how to start one. */
export function CompareFromDevice({ inline = false }: { inline?: boolean }) {
  const router = useRouter();
  const list = useCompareList();
  const query = list.map((item) => `id=${item.id}`).join("&");

  useEffect(() => {
    if (!inline && query) router.replace(`/compare?${query}`);
  }, [inline, query, router]);

  if (!inline && query)
    return <p className="mx-auto max-w-7xl px-4 pt-6 text-neutral-700">Opening your comparison…</p>;

  const help = (
    <p className="mt-2 text-neutral-700">
      Choose “Add to compare” on up to 4 products from the same category, then come back here.
    </p>
  );
  if (inline) {
    return (
      <div className="mt-4">
        {list.length > 0 && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              clearCompare();
              router.replace("/compare");
            }}
          >
            Start a new comparison
          </button>
        )}
        {help}
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6">
      <h1 className="t-display">Compare</h1>
      <p className="mt-4 text-lg text-neutral-700">Nothing to compare yet.</p>
      {help}
    </div>
  );
}

/** Removes one product from the comparison on screen (which may be a shared link). */
export function CompareRemove({ id, shown }: { id: string; shown: string[] }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="mt-1 min-h-11 t-small font-semibold text-primary underline"
      onClick={() => {
        removeFromCompare(id);
        const rest = shown.filter((other) => other !== id);
        router.replace(
          rest.length > 0 ? `/compare?${rest.map((r) => `id=${r}`).join("&")}` : "/compare",
        );
      }}
    >
      Remove
    </button>
  );
}
