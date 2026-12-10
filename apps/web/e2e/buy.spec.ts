import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, refuseOptionalStorage } from "./helpers";

const LEGION = "/p/lenovo-legion-5-gaming-laptop";

test("choose an option, add it to the cart and change the quantity", async ({ page }) => {
  await page.goto(LEGION);
  await refuseOptionalStorage(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Lenovo Legion 5 Gaming Laptop" }),
  ).toBeVisible();
  await expectNoSidewaysScroll(page);

  const bigger = page.getByRole("radio", { name: /32 GB RAM/ });
  await bigger.check();
  await expect(bigger).toBeChecked();
  await expect(page).toHaveURL(/variant=/);
  await page.getByRole("button", { name: "Add to cart" }).first().click();

  const miniCart = page.getByRole("dialog", { name: "Your cart" });
  await expect(miniCart).toContainText("32 GB RAM / 1 TB SSD");
  await expect(miniCart).toContainText("₹1,49,990");
  await miniCart.getByRole("link", { name: "View cart" }).click();

  await expect(page).toHaveURL(/\/cart$/);
  const summary = page.getByRole("complementary", { name: "Cart summary" });
  await expect(summary).toContainText("₹1,49,990.00");
  await page.getByRole("button", { name: /^Add one more Lenovo Legion 5/ }).click();
  await expect(summary).toContainText("₹2,99,980.00");
  await expectNoSidewaysScroll(page);
});

test("compare two processors side by side", async ({ page }) => {
  await page.goto("/p/amd-ryzen-7-7800x3d-processor");
  await refuseOptionalStorage(page);
  await page.getByRole("button", { name: "Add to compare" }).click();
  await page.goto("/p/intel-core-i7-14700k-processor");
  await page.getByRole("button", { name: "Add to compare" }).click();
  await page.getByRole("link", { name: "Compare (2)" }).click();

  await expect(page).toHaveURL(/\/compare/);
  const table = page.getByRole("table");
  await expect(table).toContainText("AMD Ryzen 7 7800X3D");
  await expect(table).toContainText("Intel Core i7-14700K");
  await expectNoSidewaysScroll(page);
});
