"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordRequestSchema, messageResponseSchema } from "@icon/shared/auth";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useApi } from "../providers";
import { FormAlert, TextField } from "./fields";
import { useApiForm } from "./use-api-form";

export function ForgotPasswordForm() {
  const api = useApi();
  const [sent, setSent] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { email: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const { formError, setFormError, report } = useApiForm(form.setError, ["email"]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      setSent(
        (await api.request("POST", "/v1/auth/password/forgot", messageResponseSchema, values))
          .message,
      );
    } catch (error) {
      report(error);
    }
  });

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert tone="success">{sent}</FormAlert>
        <p className="text-neutral-700">
          The link works for 30 minutes. Check your spam folder if it has not arrived.
        </p>
        <Link href="/sign-in" className="btn btn-outline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      <p className="text-neutral-700">
        Enter the email address you use with us and we will send you a link to choose a new
        password.
      </p>
      {formError && <FormAlert>{formError}</FormAlert>}
      <TextField
        label="Email address"
        type="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        error={errors.email?.message}
        {...form.register("email")}
      />
      <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
        {isSubmitting ? "Sending…" : "Send reset link"}
      </button>
    </form>
  );
}
