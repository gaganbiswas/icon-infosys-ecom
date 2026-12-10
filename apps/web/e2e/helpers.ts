import { expect, type Page } from "@playwright/test";

/** Answers the consent banner the way a privacy-minded visitor would. */
export async function refuseOptionalStorage(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Essential only" }).click();
  await expect(page.getByRole("region", { name: "Cookies and storage" })).toBeHidden();
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}
