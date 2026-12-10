"use client";

import { OPEN_CONSENT_EVENT } from "./cookie-banner";

export function CookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))}
      className="mt-1 inline-flex min-h-11 items-center text-neutral-800 underline-offset-2 hover:underline"
    >
      Cookie settings
    </button>
  );
}
