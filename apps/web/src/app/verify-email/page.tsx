import type { Metadata } from "next";
import { AuthCard } from "../../components/auth/fields";
import { VerifyEmail } from "../../components/auth/verify-email";

export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <AuthCard title="Confirm your email">
      <VerifyEmail />
    </AuthCard>
  );
}
