import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "../../components/auth/fields";
import { SignInForm } from "../../components/auth/sign-in-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <AuthCard title="Sign in">
      <Suspense>
        <SignInForm />
      </Suspense>
    </AuthCard>
  );
}
