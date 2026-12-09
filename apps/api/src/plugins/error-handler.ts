/**
 * Centralised error handling (CLAUDE.md §7, §8): every failure leaves as the standard error shape,
 * clients get generic messages, and details (stack, cause) go only to the logs.
 */
import type { FastifyError, FastifyInstance } from "fastify";
import { AppError, HTTP_ERRORS, INTERNAL_ERROR, errorBody } from "../lib/errors.ts";
import type { ErrorDetail } from "../lib/errors.ts";

interface ValidationIssue {
  instancePath?: string;
  message?: string;
}

function validationDetails(validation: readonly ValidationIssue[]): ErrorDetail[] {
  return validation.map((issue) => ({
    path: issue.instancePath ?? "",
    message: issue.message ?? "is invalid",
  }));
}

function hasValidation(error: unknown): error is { validation: ValidationIssue[] } {
  return (
    typeof error === "object" &&
    error !== null &&
    "validation" in error &&
    Array.isArray(error.validation)
  );
}

// Must be called on the root instance (not inside an encapsulated plugin) so it covers every route.
export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const { code, message } = HTTP_ERRORS[404] ?? INTERNAL_ERROR;
    return reply.code(404).send(errorBody(code, message, request.id));
  });

  app.setErrorHandler((error: FastifyError | AppError | Error, request, reply) => {
    if (error instanceof AppError) {
      const level = error.statusCode >= 500 ? "error" : "info";
      request.log[level]({ err: error }, "request failed");
      return reply
        .headers(error.headers)
        .code(error.statusCode)
        .send(errorBody(error.code, error.message, request.id, error.details));
    }

    if ("code" in error && typeof error.code === "string" && error.code.startsWith("FST_CSRF_")) {
      request.log.info({ err: error }, "csrf check failed");
      return reply
        .code(403)
        .send(
          errorBody(
            "CSRF_TOKEN_INVALID",
            "Your security token is missing or has expired. Refresh and try again.",
            request.id,
          ),
        );
    }

    const statusCode = "statusCode" in error ? error.statusCode : undefined;
    const known = statusCode === undefined ? undefined : HTTP_ERRORS[statusCode];
    if (statusCode !== undefined && known && statusCode < 500) {
      request.log.info({ err: error }, "client error");
      if (hasValidation(error)) {
        return reply
          .code(400)
          .send(
            errorBody(
              "VALIDATION_ERROR",
              "The request is invalid.",
              request.id,
              validationDetails(error.validation),
            ),
          );
      }
      return reply.code(statusCode).send(errorBody(known.code, known.message, request.id));
    }
    if (statusCode === 503 && known) {
      // e.g. @fastify/under-pressure shedding load; it has already set Retry-After.
      request.log.warn({ err: error }, "service unavailable");
      return reply.code(503).send(errorBody(known.code, known.message, request.id));
    }

    request.log.error({ err: error }, "unhandled error");
    return reply.code(500).send(errorBody(INTERNAL_ERROR.code, INTERNAL_ERROR.message, request.id));
  });
}
