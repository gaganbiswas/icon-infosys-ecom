"use client";

/**
 * Small lists kept on this device: recent searches and recently viewed products (only with
 * consent), and the compare list (the visitor's own selection, so strictly necessary).
 */
import { COMPARE_MAX } from "@icon/shared/catalog";
import { useSyncExternalStore } from "react";
import { RECENT_SEARCHES_KEY, RECENTLY_VIEWED_KEY, readConsent, subscribeConsent } from "./consent";
import type { ConsentChoice } from "./consent";

export const COMPARE_KEY = "icon-compare";
const listeners = new Set<() => void>();

function readJson<T>(key: string, isValid: (value: unknown) => value is T): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isValid) : [];
  } catch {
    return [];
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or refused: the list simply is not remembered.
  }
  snapshots.clear();
  for (const listener of listeners) listener();
}

// useSyncExternalStore needs the same object back while nothing has changed.
const snapshots = new Map<string, unknown>();
function cached<T>(key: string, read: () => T): T {
  if (!snapshots.has(key)) snapshots.set(key, read());
  return snapshots.get(key) as T;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = () => {
    snapshots.clear();
    listener();
  };
  window.addEventListener("storage", onStorage);
  const unsubscribeConsent = subscribeConsent(onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    unsubscribeConsent();
  };
}

const EMPTY: never[] = [];
const isString = (value: unknown): value is string => typeof value === "string";

export function useConsent(): ConsentChoice | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => cached("consent", readConsent),
    // Unknown while rendering on the server.
    () => undefined,
  );
}

// ─── Recent searches ────────────────────────────────────────────────────────────────────────────

const RECENT_SEARCH_LIMIT = 5;

export function useRecentSearches(): string[] {
  return useSyncExternalStore(
    subscribe,
    () =>
      cached(RECENT_SEARCHES_KEY, () =>
        readConsent() === "accepted" ? readJson(RECENT_SEARCHES_KEY, isString) : [],
      ),
    () => EMPTY,
  );
}

export function rememberSearch(query: string): void {
  if (readConsent() !== "accepted") return;
  const text = query.trim().slice(0, 100);
  if (!text) return;
  const rest = readJson(RECENT_SEARCHES_KEY, isString).filter(
    (q) => q.toLowerCase() !== text.toLowerCase(),
  );
  writeJson(RECENT_SEARCHES_KEY, [text, ...rest].slice(0, RECENT_SEARCH_LIMIT));
}

export function clearRecentSearches(): void {
  writeJson(RECENT_SEARCHES_KEY, []);
}

// ─── Recently viewed ────────────────────────────────────────────────────────────────────────────

const RECENTLY_VIEWED_LIMIT = 8;
const isSlug = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9-]{1,220}$/.test(value);

export function useRecentlyViewed(): string[] {
  return useSyncExternalStore(
    subscribe,
    () =>
      cached(RECENTLY_VIEWED_KEY, () =>
        readConsent() === "accepted" ? readJson(RECENTLY_VIEWED_KEY, isSlug) : [],
      ),
    () => EMPTY,
  );
}

export function rememberViewed(slug: string): void {
  if (readConsent() !== "accepted" || !isSlug(slug)) return;
  const rest = readJson(RECENTLY_VIEWED_KEY, isSlug).filter((s) => s !== slug);
  writeJson(RECENTLY_VIEWED_KEY, [slug, ...rest].slice(0, RECENTLY_VIEWED_LIMIT));
}

// ─── Compare ────────────────────────────────────────────────────────────────────────────────────

export interface CompareItem {
  id: string;
  slug: string;
  name: string;
  /** Products can only be compared within one category (§5.3). */
  category: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isCompareItem = (value: unknown): value is CompareItem => {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    UUID.test(item.id) &&
    isSlug(item.slug) &&
    typeof item.name === "string" &&
    isSlug(item.category)
  );
};

export function useCompareList(): CompareItem[] {
  return useSyncExternalStore(
    subscribe,
    () => cached(COMPARE_KEY, () => readJson(COMPARE_KEY, isCompareItem).slice(0, COMPARE_MAX)),
    () => EMPTY,
  );
}

export type CompareResult = "added" | "replaced" | "full";

/** Adds a product; one from another category starts a new list. */
export function addToCompare(item: CompareItem): CompareResult {
  const list = readJson(COMPARE_KEY, isCompareItem).filter((entry) => entry.id !== item.id);
  if (list.length > 0 && list[0]?.category !== item.category) {
    writeJson(COMPARE_KEY, [item]);
    return "replaced";
  }
  if (list.length >= COMPARE_MAX) return "full";
  writeJson(COMPARE_KEY, [...list, item]);
  return "added";
}

export function removeFromCompare(id: string): void {
  writeJson(
    COMPARE_KEY,
    readJson(COMPARE_KEY, isCompareItem).filter((entry) => entry.id !== id),
  );
}

export function clearCompare(): void {
  writeJson(COMPARE_KEY, []);
}
