"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { PASSWORD_MIN_LENGTH, messageResponseSchema, newPasswordSchema } from "@icon/shared/auth";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ApiRequestError } from "../../lib/browser-api";
import { useHashToken } from "../../lib/hash-token";
import { useSessionChanged } from "../../lib/hooks";
import { useApi } from "../providers";
import { FormAlert, PasswordField } from "./fields";
import { useApiForm } from "./use-api-form";

const formSchema = z.strictObject({ password: newPasswordSchema });

export function ResetPasswordForm() {
  const api = useApi();
  const linkCode = useHashToken();
  const changed = useSessionChanged();
  const [done, setDone] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { password: "" } });
  const { errors, isSubmitting } = form.formState;
  const { formError, setFormError, report } = useApiForm(form.setError, ["password"]);

  const submit = form.handleSubmit(async (values) => {
    if (!linkCode) return;
    setFormError(null);
    try {
      const result = await api.request("POST", "/v1/auth/password/reset", messageResponseSchema, {
        token: linkCode,
        password: values.password,
      });
      // Every session ends when a password is reset (§5.1), including this browser's.
      await changed();
      setDone(result.message);
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "INVALID_OR_EXPIRED_TOKEN")
        setExpired(true);
      else report(error);
    }
  });

  if (linkCode === undefined) return null;
  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert tone="success">{done}</FormAlert>
        <Link href="/sign-in" className="btn btn-primary">
          Sign in
        </Link>
      </div>
    );
  }
  if (linkCode === null || expired) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert>
          {linkCode === null
            ? "This link is incomplete. Open the link from your email again."
            : "This link has expired or has already been used. Links work for 30 minutes."}
        </FormAlert>
        <Link href="/forgot-password" className="btn btn-primary">
          Get a new link
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      {formError && <FormAlert>{formError}</FormAlert>}
      <PasswordField
        label="New password"
        autoComplete="new-password"
        hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters.`}
        error={errors.password?.message}
        {...form.register("password")}
      />
      <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
        {isSubmitting ? "Saving…" : "Save new password"}
      </button>
    </form>
  );
}
