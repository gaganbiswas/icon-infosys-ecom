"use client";

/**
 * Full-screen search on phones, a panel on larger screens (§17), with live suggestions from the
 * API's autocomplete (debounced; the API caches it for 60 s, §5.4). Keyboard: arrows move through
 * suggestions, Enter opens one or searches, Escape closes.
 */
import { AUTOCOMPLETE_MIN_LENGTH, autocompleteResponseSchema } from "@icon/shared/catalog";
import type { AutocompleteResponse } from "@icon/shared/catalog";
import { codePoints } from "@icon/shared/text";
import * as Dialog from "@radix-ui/react-dialog";
import { Clock, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { clearRecentSearches, rememberSearch, useRecentSearches } from "../lib/device-lists";
import { ProductImage } from "./picture";
import { Price } from "./price";
import { useApi } from "./providers";

type Suggestion = AutocompleteResponse["suggestions"][number];
const DEBOUNCE_MS = 200;

export function SearchOverlay({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          className="anim-fade fixed inset-0 z-50 flex flex-col bg-white pt-[env(safe-area-inset-top)] outline-none md:inset-x-4 md:top-4 md:bottom-auto md:mx-auto md:max-h-[80dvh] md:max-w-2xl md:rounded-lg md:shadow-xl"
          aria-describedby={undefined}
        >
          <Dialog.Title className="sr-only">Search products</Dialog.Title>
          {open && (
            <SearchPanel
              onClose={() => {
                onOpenChange(false);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const router = useRouter();
  const recent = useRecentSearches();
  const listId = useId();
  const [text, setText] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const trimmed = text.trim();
  const showSuggestions = codePoints(trimmed) >= AUTOCOMPLETE_MIN_LENGTH;

  useEffect(() => {
    if (!showSuggestions) return;
    const ticket = ++latest.current;
    const timer = window.setTimeout(() => {
      api
        .request(
          "GET",
          `/v1/search/autocomplete?${new URLSearchParams({ q: trimmed }).toString()}`,
          autocompleteResponseSchema,
        )
        .then((result) => {
          if (ticket !== latest.current) return;
          setSuggestions(result.suggestions);
          setActive(-1);
          setFailed(false);
        })
        .catch(() => {
          if (ticket === latest.current) setFailed(true);
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [api, trimmed, showSuggestions]);

  const visible = showSuggestions ? suggestions : [];

  function search(query: string) {
    const q = query.trim();
    if (!q) return;
    rememberSearch(q);
    onClose();
    router.push(`/search?${new URLSearchParams({ q }).toString()}`);
  }

  function open(suggestion: Suggestion) {
    rememberSearch(trimmed);
    onClose();
    router.push(`/p/${suggestion.slug}`);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (visible.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % visible.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index <= 0 ? visible.length - 1 : index - 1));
    }
  }

  const activeSuggestion = active >= 0 ? visible[active] : undefined;

  return (
    <>
      <form
        role="search"
        className="flex items-center gap-1 border-b border-neutral-200 px-2 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (activeSuggestion) open(activeSuggestion);
          else search(text);
        }}
      >
        <Search size={22} aria-hidden="true" className="ml-2 flex-none text-neutral-600" />
        <input
          type="search"
          name="q"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search laptops, parts, software…"
          aria-label="Search products"
          role="combobox"
          aria-expanded={visible.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeSuggestion ? `${listId}-${activeSuggestion.id}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={100}
          autoFocus
          className="min-h-12 flex-1 bg-transparent px-2 outline-none"
        />
        <Dialog.Close className="icon-btn" aria-label="Close search">
          <X size={22} aria-hidden="true" />
        </Dialog.Close>
      </form>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        <ul id={listId} role="listbox" aria-label="Suggestions">
          {visible.map((suggestion, index) => (
            <li
              key={suggestion.id}
              id={`${listId}-${suggestion.id}`}
              role="option"
              aria-selected={index === active}
              onClick={() => {
                open(suggestion);
              }}
              className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-md px-2 py-2 ${index === active ? "bg-neutral-100" : "hover:bg-neutral-50"}`}
            >
              <div className="h-12 w-12 flex-none rounded bg-neutral-50 p-1">
                <ProductImage
                  image={suggestion.image}
                  sizes="48px"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 leading-snug">{suggestion.name}</p>
                {suggestion.brand && <p className="t-small text-neutral-600">{suggestion.brand}</p>}
              </div>
              <Price price={suggestion.price} size="sm" />
            </li>
          ))}
        </ul>

        {showSuggestions && (
          <button
            type="button"
            onClick={() => {
              search(text);
            }}
            className="mt-1 flex min-h-12 w-full items-center gap-2 rounded-md px-2 font-semibold text-primary hover:bg-neutral-50"
          >
            See all results for “{trimmed}”
          </button>
        )}
        {showSuggestions && failed && (
          <p className="px-2 py-3 text-neutral-700">
            Suggestions are unavailable right now. Press Enter to search.
          </p>
        )}

        {!showSuggestions && recent.length > 0 && (
          <section aria-labelledby={`${listId}-recent`} className="px-2 py-2">
            <div className="flex items-center justify-between">
              <h2 id={`${listId}-recent`} className="font-semibold">
                Recent searches
              </h2>
              <button
                type="button"
                onClick={clearRecentSearches}
                className="min-h-11 px-2 t-small text-primary underline"
              >
                Clear
              </button>
            </div>
            <ul>
              {recent.map((query) => (
                <li key={query}>
                  <button
                    type="button"
                    onClick={() => {
                      search(query);
                    }}
                    className="flex min-h-11 w-full items-center gap-3 rounded-md px-1 text-left hover:bg-neutral-50"
                  >
                    <Clock size={18} aria-hidden="true" className="text-neutral-500" />
                    {query}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
