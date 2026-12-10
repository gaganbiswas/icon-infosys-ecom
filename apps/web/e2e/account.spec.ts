import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, refuseOptionalStorage } from "./helpers";

test("registration explains each problem next to its field", async ({ page }) => {
  await page.goto("/register");
  await refuseOptionalStorage(page);
  await page.getByLabel("Full name").fill("K. R. Narayanan");
  await page.getByLabel("Email address").fill("not-an-email");
  await page.getByLabel("Mobile number").fill("98765 4321");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByLabel("Email address")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Mobile number")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByLabel("Full name")).not.toHaveAttribute("aria-invalid", "true");
  await expectNoSidewaysScroll(page);
});

test("sign-in refuses wrong details without saying which was wrong", async ({ page, isMobile }) => {
  // Once is enough: the message does not depend on the device, and every try counts towards
  // the API's sign-in limits (§5.1). A fresh address keeps reruns clear of the account lock.
  test.skip(isMobile, "Runs on desktop only.");
  await page.goto("/sign-in");
  await refuseOptionalStorage(page);
  await page.getByLabel("Email address").fill(`nobody-${String(Date.now())}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("a wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Invalid email or password",
  );
});

test("an email link without its code says what to do", async ({ page }) => {
  await page.goto("/verify-email");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is incomplete");
  await page.goto("/reset-password");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is incomplete");
});
