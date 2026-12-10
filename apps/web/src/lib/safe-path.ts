/**
 * Where to send someone after signing in. Only paths on this site are accepted, so a crafted
 * ?next= link cannot bounce customers to another site (open redirect).
 */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\s\\]/.test(value)) return fallback;
  try {
    const url = new URL(value, "https://storefront.invalid");
    if (url.origin !== "https://storefront.invalid") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
