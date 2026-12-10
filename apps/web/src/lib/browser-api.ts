/**
 * Browser calls to the API (cart, wishlist, sign-in). Cookies are HttpOnly and sent with
 * `credentials: "include"`; every change carries an X-CSRF-Token header (§7). Tokens are bound to
 * the session, so they are dropped after signing in or out and fetched again when next needed.
 */
import { csrfResponseSchema } from "@icon/shared/auth";
import type { z } from "zod";

export interface FieldError {
  path: string;
  message: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: FieldError[];

  constructor(status: number, code: string, message: string, details: FieldError[] = []) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Shown when the API cannot be reached or answers with something unexpected. */
export const NETWORK_MESSAGE = "We could not reach the shop. Check your connection and try again.";

type Method = "GET" | "POST" | "PUT" | "DELETE";

export interface BrowserApi {
  request<S extends z.ZodType>(
    method: Method,
    path: string,
    schema: S,
    body?: unknown,
  ): Promise<z.infer<S>>;
  /** For responses without a body (204). */
  send(method: Method, path: string, body?: unknown): Promise<void>;
  /** Forget the CSRF token: call after signing in or out. */
  resetCsrf(): void;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; details?: FieldError[] };
}

export function createBrowserApi(baseUrl: string): BrowserApi {
  let csrf: Promise<string> | null = null;

  async function raw(
    method: Method,
    path: string,
    body: unknown,
    retry: boolean,
  ): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") headers["x-csrf-token"] = await token();
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        credentials: "include",
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiRequestError(0, "NETWORK_ERROR", NETWORK_MESSAGE);
    }
    if (response.ok) return response;
    let envelope: ErrorEnvelope;
    try {
      envelope = (await response.json()) as ErrorEnvelope;
    } catch {
      envelope = {};
    }
    const code = envelope.error?.code ?? "UNKNOWN";
    // The session changed under us (signed in elsewhere, expired): get a new token once.
    if (code === "CSRF_TOKEN_INVALID" && retry) {
      csrf = null;
      return raw(method, path, body, false);
    }
    throw new ApiRequestError(
      response.status,
      code,
      envelope.error?.message ?? NETWORK_MESSAGE,
      envelope.error?.details ?? [],
    );
  }

  function token(): Promise<string> {
    csrf ??= fetch(`${baseUrl}/v1/auth/csrf`, {
      credentials: "include",
      headers: { accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok)
          throw new ApiRequestError(response.status, "CSRF_UNAVAILABLE", NETWORK_MESSAGE);
        return csrfResponseSchema.parse(await response.json()).token;
      })
      .catch((error: unknown) => {
        csrf = null;
        throw error instanceof ApiRequestError
          ? error
          : new ApiRequestError(0, "NETWORK_ERROR", NETWORK_MESSAGE);
      });
    return csrf;
  }

  return {
    async request(method, path, schema, body) {
      const response = await raw(method, path, body, true);
      const parsed = schema.safeParse(await response.json().catch(() => undefined));
      if (!parsed.success)
        throw new ApiRequestError(response.status, "BAD_RESPONSE", NETWORK_MESSAGE);
      return parsed.data;
    },
    async send(method, path, body) {
      await raw(method, path, body, true);
    },
    resetCsrf() {
      csrf = null;
    },
  };
}
