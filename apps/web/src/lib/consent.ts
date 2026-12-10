/**
 * Cookie and storage consent (DPDP Act 2023, §5.12). The shop's cookies are all strictly
 * necessary (session, cart, CSRF), and so is the compare list, which the visitor fills
 * themselves. The only optional storage is "recently viewed" products and recent searches, kept on
 * this device, which is off until the visitor agrees.
 */
export const CONSENT_KEY = "icon-consent";
export const CONSENT_VERSION = 1;

export type ConsentChoice = "accepted" | "rejected";

interface StoredConsent {
  v: number;
  choice: ConsentChoice;
  at: string;
}

const listeners = new Set<() => void>();

export function readConsent(): ConsentChoice | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredConsent>;
    if (stored.v !== CONSENT_VERSION) return null;
    return stored.choice === "accepted" || stored.choice === "rejected" ? stored.choice : null;
  } catch {
    return null;
  }
}

export function saveConsent(choice: ConsentChoice): void {
  const stored: StoredConsent = { v: CONSENT_VERSION, choice, at: new Date().toISOString() };
  try {
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify(stored));
  } catch {
    // Private browsing may refuse storage: the choice then lasts for this page only.
  }
  if (choice === "rejected") forgetOptionalStorage();
  for (const listener of listeners) listener();
}

export function subscribeConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const RECENTLY_VIEWED_KEY = "icon-recently-viewed";
export const RECENT_SEARCHES_KEY = "icon-recent-searches";

function forgetOptionalStorage(): void {
  try {
    window.localStorage.removeItem(RECENTLY_VIEWED_KEY);
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Nothing stored.
  }
}
