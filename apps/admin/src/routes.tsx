import { BRAND, adminPageTitle } from "@icon/shared/brand";
import type { RouteObject } from "react-router";

// Placeholder until admin auth and the dashboard (Milestone 8). Built at 360 px first (§17).
function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-screen-sm flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <title>{adminPageTitle()}</title>
      <img
        src="/brand/logo.png"
        alt={BRAND.logoAlt}
        width={1522}
        height={559}
        className="h-auto w-56"
      />
      <h1 className="text-xl font-bold text-neutral-900">{BRAND.adminTitle}</h1>
      <p className="text-base text-neutral-600">Staff sign-in arrives with the admin panel.</p>
    </main>
  );
}

function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-screen-sm flex-col items-center justify-center gap-4 px-4 text-center">
      <title>{adminPageTitle("Not found")}</title>
      <h1 className="text-xl font-bold text-neutral-900">Page not found</h1>
      <a
        href="/"
        className="inline-flex min-h-11 items-center rounded-lg px-4 font-semibold text-primary underline"
      >
        Back to the admin home
      </a>
    </main>
  );
}

export const routes: RouteObject[] = [
  { path: "/", element: <Home /> },
  { path: "*", element: <NotFound /> },
];
