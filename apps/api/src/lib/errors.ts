/** The API's error contract (CLAUDE.md §8). */

export interface ErrorDetail {
  path: string;
  message: string;
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
    requestId: string;
  };
}

/**
 * An error whose code and message are safe to show the client. Anything else that is thrown becomes
 * a generic 500 and is only described in the logs.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ErrorDetail[] | undefined;

  constructor(statusCode: number, code: string, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorBody(
  code: string,
  message: string,
  requestId: string,
  details?: ErrorDetail[],
): ErrorBody {
  return { error: { code, message, ...(details ? { details } : {}), requestId } };
}

/** Client-facing code and message for HTTP errors raised by Fastify or its plugins. */
export const HTTP_ERRORS: Readonly<Record<number, { code: string; message: string }>> = {
  400: { code: "BAD_REQUEST", message: "The request is malformed." },
  401: { code: "UNAUTHENTICATED", message: "Authentication is required." },
  403: { code: "FORBIDDEN", message: "You do not have permission to do that." },
  404: { code: "NOT_FOUND", message: "Not found." },
  405: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." },
  406: { code: "NOT_ACCEPTABLE", message: "Not acceptable." },
  408: { code: "REQUEST_TIMEOUT", message: "The request took too long." },
  409: { code: "CONFLICT", message: "The resource was changed by someone else." },
  413: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large." },
  415: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Unsupported content type." },
  422: { code: "UNPROCESSABLE", message: "The request could not be processed." },
  429: { code: "RATE_LIMITED", message: "Too many requests. Please try again later." },
  503: { code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable." },
};

export const INTERNAL_ERROR = {
  code: "INTERNAL_ERROR",
  message: "An unexpected error occurred.",
} as const;
