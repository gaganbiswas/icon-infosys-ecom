"use client";

/**
 * Sends a form to the API and puts its answer where people will see it: field errors next to their
 * fields, anything else above the form.
 */
import { useState } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiRequestError, NETWORK_MESSAGE } from "../../lib/browser-api";

export function useApiForm<T extends FieldValues>(
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
) {
  const [formError, setFormError] = useState<string | null>(null);

  function report(error: unknown) {
    if (!(error instanceof ApiRequestError)) {
      setFormError(NETWORK_MESSAGE);
      return;
    }
    let placed = false;
    for (const detail of error.details) {
      // Paths arrive as JSON Pointers ("/password") or dotted ("password").
      const name = detail.path.replace(/^[/.]+/, "").split(/[/.]/)[0];
      const field = fields.find((candidate) => candidate === name);
      if (field) {
        setError(field, { type: "server", message: detail.message });
        placed = true;
      }
    }
    setFormError(placed ? null : error.message);
  }

  return { formError, setFormError, report };
}
