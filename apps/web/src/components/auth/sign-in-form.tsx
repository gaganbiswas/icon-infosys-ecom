"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { loginRequestSchema, sessionResponseSchema } from "@icon/shared/auth";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { useSessionChanged } from "../../lib/hooks";
import { safeNextPath } from "../../lib/safe-path";
import { useApi } from "../providers";
import { FormAlert, PasswordField, TextField } from "./fields";
import { useApiForm } from "./use-api-form";

export function SignInForm() {
  const api = useApi();
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const changed = useSessionChanged();
  const form = useForm({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });
  const { errors, isSubmitting } = form.formState;
  const { formError, setFormError, report } = useApiForm(form.setError, ["email", "password"]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api.request("POST", "/v1/auth/login", sessionResponseSchema, values);
      await changed();
      router.push(next);
      router.refresh();
    } catch (error) {
      report(error);
    }
  });

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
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
      <PasswordField
        label="Password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...form.register("password")}
      />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="h-5 w-5 accent-primary"
          {...form.register("rememberMe")}
        />
        Keep me signed in on this device for 30 days
      </label>
      <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
        {isSubmitting ? "Signing in…" : "Sign in"}
      </button>
      <p>
        <Link href="/forgot-password" className="font-medium text-primary underline">
          Forgotten your password?
        </Link>
      </p>
      <p className="border-t border-neutral-200 pt-5 text-neutral-700">
        New to Icon Infosys?{" "}
        <Link
          href={`/register${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`}
          className="font-semibold text-primary underline"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
