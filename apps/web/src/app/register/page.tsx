import type { Metadata } from "next";
import { AuthCard } from "../../components/auth/fields";
import { RegisterForm } from "../../components/auth/register-form";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <AuthCard title="Create an account">
      <RegisterForm />
    </AuthCard>
  );
}
