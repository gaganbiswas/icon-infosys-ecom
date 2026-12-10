import type { Metadata } from "next";
import { AuthCard } from "../../components/auth/fields";
import { ResetPasswordForm } from "../../components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <AuthCard title="Choose a new password">
      <ResetPasswordForm />
    </AuthCard>
  );
}
