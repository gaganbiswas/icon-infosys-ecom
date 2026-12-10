"use client";

/**
 * Email links carry their token after # (never sent to any server, so not in logs or Referer).
 * The token is read once, then removed from the address bar and history.
 */
import { useSyncExternalStore } from "react";

let taken: string | null | undefined;

function read(): string | null {
  const hash = window.location.hash;
  const linkCode = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).get("token");
  if (linkCode !== null) {
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    taken = linkCode;
  }
  taken ??= null;
  return taken;
}

const subscribe = () => () => undefined;

/** The link's token; null when there is none; undefined while rendering on the server. */
export function useHashToken(): string | null | undefined {
  return useSyncExternalStore(subscribe, read, () => undefined);
}
