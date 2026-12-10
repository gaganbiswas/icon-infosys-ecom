"use client";

/** Filters in a bottom sheet on phones and tablets (§17); the same form sits in a sidebar on desktop. */
import type { Facets } from "@icon/shared/catalog";
import * as Dialog from "@radix-ui/react-dialog";
import { SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import type { ListingParams } from "../../lib/listing-params";
import { FilterForm } from "./filter-form";
import type { ListingSource } from "./types";

export function FilterSheet(props: {
  facets: Facets;
  params: ListingParams;
  source: ListingSource;
  q?: string;
  currency: string;
  activeCount: number;
}) {
  const [open, setOpen] = useState(false);
  const { activeCount, ...form } = props;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="btn btn-outline lg:hidden">
        <SlidersHorizontal size={18} aria-hidden="true" />
        Filter{activeCount > 0 ? ` (${String(activeCount)})` : ""}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="anim-sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-xl bg-white outline-none"
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-2">
            <Dialog.Title className="t-subheading">Filter</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label="Close filters">
              <X size={22} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto px-4 pt-4">
            <FilterForm
              {...form}
              mode="sheet"
              onApplied={() => {
                setOpen(false);
              }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
