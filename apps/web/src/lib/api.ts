/**
 * Server-side reads from the API. Every response is checked against the shared schema (§14): if
 * the API and storefront ever disagree, the page fails loudly instead of rendering nonsense.
 *
 * Caching: pages render per request (nonce CSP, §7), so cached reads go through Next's data
 * cache with a lifetime and tags; live data (stock, carts) is never cached here.
 */
import { notFound } from "next/navigation";
import type { z } from "zod";
import { storefrontEnv } from "./env";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, code: string | undefined, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export interface ReadOptions {
  /** Seconds to reuse the response for; omit for live data. */
  revalidate?: number;
  /** Cache tags, so admin changes can refresh pages at once (revalidateTag). */
  tags?: string[];
}

const TIMEOUT_MS = 8_000;

export async function apiGet<S extends z.ZodType>(
  path: string,
  schema: S,
  options: ReadOptions = {},
): Promise<z.infer<S>> {
  const cache =
    options.revalidate === undefined
      ? ({ cache: "no-store" } as const)
      : {
          next: { revalidate: options.revalidate, ...(options.tags ? { tags: options.tags } : {}) },
        };
  const env = storefrontEnv();
  const headers: Record<string, string> = { accept: "application/json" };
  if (env.internalApiToken) headers["x-internal-token"] = env.internalApiToken;
  const response = await fetch(`${env.apiInternalUrl}${path}`, {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...cache,
  });
  if (!response.ok) {
    let code: string | undefined;
    try {
      code = ((await response.json()) as { error?: { code?: string } }).error?.code;
    } catch {
      code = undefined;
    }
    throw new ApiError(response.status, code, `GET ${path} failed with ${String(response.status)}`);
  }
  return schema.parse(await response.json());
}

/** Like apiGet, but a 404 (or a 400 from a malformed slug) shows the not-found page. */
export async function apiGetOrNotFound<S extends z.ZodType>(
  path: string,
  schema: S,
  options: ReadOptions = {},
): Promise<z.infer<S>> {
  try {
    return await apiGet(path, schema, options);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}

/** A query string from defined values; arrays become repeated parameters. */
export function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params) as [string, unknown][]) {
    if (Array.isArray(value)) {
      for (const item of value) if (typeof item === "string") search.append(key, item);
    } else if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      search.append(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
