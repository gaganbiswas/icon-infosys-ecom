"use client";

import type { CategoryNode } from "@icon/shared/catalog";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "./providers";
import { useSession, useSessionChanged } from "../lib/hooks";

/** Slide-in navigation (§17): departments with their sub-categories, and the account links. */
export function NavDrawer({
  open,
  onOpenChange,
  categories,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: CategoryNode[];
}) {
  const close = () => {
    onOpenChange(false);
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="anim-left fixed inset-y-0 left-0 z-50 flex w-[min(22rem,88vw)] flex-col bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl outline-none">
          <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-2">
            <Dialog.Title className="t-subheading">Shop by department</Dialog.Title>
            <Dialog.Close className="icon-btn" aria-label="Close menu">
              <X size={22} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Departments and your account</Dialog.Description>
          <nav aria-label="Departments" className="flex-1 overflow-y-auto px-2 py-2">
            <ul>
              {categories.map((category) => (
                <DepartmentItem key={category.id} category={category} onNavigate={close} />
              ))}
            </ul>
          </nav>
          <AccountLinks onNavigate={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DepartmentItem({
  category,
  onNavigate,
}: {
  category: CategoryNode;
  onNavigate: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = `dept-${category.id}`;
  return (
    <li>
      <div className="flex items-center">
        <Link
          href={`/c/${category.slug}`}
          onClick={onNavigate}
          className="flex min-h-12 flex-1 items-center rounded-md px-3 font-semibold hover:bg-neutral-100"
        >
          {category.name}
        </Link>
        {category.children.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={`${expanded ? "Hide" : "Show"} ${category.name} categories`}
            onClick={() => {
              setExpanded((value) => !value);
            }}
          >
            <ChevronDown size={20} aria-hidden="true" className={expanded ? "rotate-180" : ""} />
          </button>
        )}
      </div>
      {category.children.length > 0 && (
        <ul id={panelId} hidden={!expanded} className="mb-2 ml-3 border-l border-neutral-200 pl-2">
          {category.children.map((child) => (
            <li key={child.id}>
              <Link
                href={`/c/${child.slug}`}
                onClick={onNavigate}
                className="flex min-h-11 items-center rounded-md px-3 text-neutral-800 hover:bg-neutral-100"
              >
                {child.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function AccountLinks({ onNavigate }: { onNavigate: () => void }) {
  const session = useSession();
  const api = useApi();
  const changed = useSessionChanged();
  const [busy, setBusy] = useState(false);
  const user = session.data ?? null;

  async function signOut() {
    setBusy(true);
    try {
      await api.send("POST", "/v1/auth/logout");
    } catch {
      // Signed out already, or offline: the next read shows the truth.
    }
    await changed();
    setBusy(false);
    onNavigate();
  }

  return (
    <div className="border-t border-neutral-200 px-4 py-3">
      {user ? (
        <div className="flex flex-col gap-1">
          <p className="t-small text-neutral-600">Signed in as {user.fullName}</p>
          <Link
            href="/wishlist"
            onClick={onNavigate}
            className="flex min-h-11 items-center font-medium hover:underline"
          >
            Wishlist
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className="flex min-h-11 items-center text-left font-medium hover:underline"
          >
            Sign out
          </button>
        </div>
      ) : (
        <div className="flex gap-3">
          <Link href="/sign-in" onClick={onNavigate} className="btn btn-primary flex-1">
            Sign in
          </Link>
          <Link href="/register" onClick={onNavigate} className="btn btn-outline flex-1">
            Create account
          </Link>
        </div>
      )}
    </div>
  );
}
