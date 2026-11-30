import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test("approving a page says what happened", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/queue/queue-worksheet");
  await page.getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /Approved Grade 7/ })).toBeVisible();
});
