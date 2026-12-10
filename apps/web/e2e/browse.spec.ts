import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, refuseOptionalStorage } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await refuseOptionalStorage(page);
});

test("home shows offers, departments and products in rupees", async ({ page }) => {
  await expect(page).toHaveTitle(/Icon Infosys/);
  await expect(page.getByRole("region", { name: "Featured offers" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Shop by department" })).toBeVisible();
  await expect(page.getByText(/₹\d/).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("search suggests products as you type and lists results", async ({ page }) => {
  await page.getByRole("button", { name: "Search products" }).click();
  const box = page.getByRole("combobox", { name: "Search products" });
  await box.fill("legion");
  await expect(page.getByRole("listbox", { name: "Suggestions" })).toContainText("Legion");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=legion/);
  await expect(page.getByRole("link", { name: /Lenovo Legion 5/ }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("search with no matches suggests a way on", async ({ page }) => {
  await page.goto("/search?q=zzqqxx");
  await expect(page.getByText(/No products found for/)).toBeVisible();
});

test("filters narrow a category listing", async ({ page, isMobile }) => {
  await page.goto("/c/laptops");
  await expect(page.getByRole("heading", { level: 1, name: "Laptops" })).toBeVisible();
  if (isMobile) {
    await page.getByRole("button", { name: /^Filter/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filter" });
    await sheet.getByRole("checkbox", { name: /Lenovo/ }).check();
    await sheet.getByRole("button", { name: "Show 1 result" }).click();
  } else {
    await page
      .getByRole("complementary", { name: "Filters" })
      .getByRole("checkbox", { name: /Lenovo/ })
      .check();
  }
  await expect(page).toHaveURL(/brand=lenovo/);
  await expect(page.getByText("1 product", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Lenovo Legion 5/ }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("an unknown product shows the not-found page", async ({ page }) => {
  const response = await page.goto("/p/no-such-product");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "We cannot find that page" })).toBeVisible();
});
