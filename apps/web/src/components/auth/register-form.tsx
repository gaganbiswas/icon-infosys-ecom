"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  PASSWORD_MIN_LENGTH,
  messageResponseSchema,
  registerRequestSchema,
} from "@icon/shared/auth";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useApi } from "../providers";
import { FormAlert, PasswordField, TextField } from "./fields";
import { ResendVerification } from "./resend-verification";
import { useApiForm } from "./use-api-form";

export function RegisterForm() {
  const api = useApi();
  const [sentTo, setSentTo] = useState<{ email: string; message: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(registerRequestSchema),
    defaultValues: { fullName: "", email: "", phone: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const { formError, setFormError, report } = useApiForm(form.setError, [
    "fullName",
    "email",
    "phone",
    "password",
  ]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await api.request("POST", "/v1/auth/register", messageResponseSchema, values);
      setSentTo({ email: values.email, message: result.message });
    } catch (error) {
      report(error);
    }
  });

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert tone="success">
          <p className="font-semibold">Check your email</p>
          <p className="mt-1">{sentTo.message}</p>
        </FormAlert>
        <p className="text-neutral-700">
          The link works for 24 hours. You can shop and sign in now; you will need to confirm your
          email address before you check out.
        </p>
        <ResendVerification email={sentTo.email} />
        <Link href="/sign-in" className="btn btn-primary">
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      {formError && <FormAlert>{formError}</FormAlert>}
      <TextField
        label="Full name"
        autoComplete="name"
        error={errors.fullName?.message}
        {...form.register("fullName")}
      />
      <TextField
        label="Email address"
        type="email"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        error={errors.email?.message}
        {...form.register("email")}
      />
      <TextField
        label="Mobile number"
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        hint="An Indian mobile number such as 98765 43210, or an international number starting with +."
        error={errors.phone?.message}
        {...form.register("phone")}
      />
      <PasswordField
        label="Password"
        autoComplete="new-password"
        hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters. A few unrelated words make a strong password.`}
        error={errors.password?.message}
        {...form.register("password")}
      />
      <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
        {isSubmitting ? "Creating your account…" : "Create account"}
      </button>
      <p className="t-small text-neutral-600">
        We use your details only to run your account and deliver your orders.
      </p>
      <p className="border-t border-neutral-200 pt-5 text-neutral-700">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-semibold text-primary underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
