"use client";

/**
 * Consent for optional storage (DPDP Act 2023, §5.12). Nothing optional is stored before a
 * choice, and both choices are equally easy. The footer link reopens it.
 */
import { useEffect, useState } from "react";
import { saveConsent } from "../lib/consent";
import { useConsent } from "../lib/device-lists";

export const OPEN_CONSENT_EVENT = "icon:open-consent";

export function CookieBanner() {
  const consent = useConsent();
  const [reopened, setReopened] = useState(false);

  // The footer's "Cookie settings" button asks for the banner again.
  useEffect(() => {
    const reopen = () => {
      setReopened(true);
    };
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => {
      window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
    };
  }, []);

  // undefined: still rendering on the server; null: no choice yet.
  if (consent === undefined || (consent !== null && !reopened)) return null;

  const choose = (choice: "accepted" | "rejected") => {
    saveConsent(choice);
    setReopened(false);
  };

  return (
    <section
      aria-label="Cookies and storage"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-300 bg-white px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgb(0_0_0/0.08)]"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 md:flex-row md:items-center md:gap-6">
        <p className="flex-1 text-neutral-800">
          We use essential cookies to keep you signed in and remember your cart. With your
          permission we also remember products you viewed and your recent searches on this device.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            className="btn btn-outline flex-1 md:flex-none"
            onClick={() => {
              choose("rejected");
            }}
          >
            Essential only
          </button>
          <button
            type="button"
            className="btn btn-primary flex-1 md:flex-none"
            onClick={() => {
              choose("accepted");
            }}
          >
            Allow all
          </button>
        </div>
      </div>
    </section>
  );
}
