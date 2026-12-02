import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test("save draft toasts the time", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/forms/form-leave");
  await page.getByLabel("Note").fill("Back on Monday.");
  await page.getByRole("button", { name: "Save draft" }).click();
  const toast = page.getByRole("status").filter({ hasText: "Saved locally at" });
  await expect(toast).toBeVisible();
  await expect(toast).toHaveText(/^Saved locally at \d{1,2}:\d{2}/);
  await expect(page.getByText("Draft saved.")).toHaveCount(0);
  // The draft really is saved.
  await page.reload();
  await expect(page.getByLabel("Note")).toHaveValue("Back on Monday.");
});

test("name and department pre-fill from the profile", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/forms/form-leave");
  const name = page.getByLabel("Employee name");
  const department = page.getByLabel("Department");
  await expect(name).toHaveValue("Demo Teacher");
  await expect(department).toHaveValue("Science");
  // The pre-filled values stay editable, and a saved draft is never overwritten by the profile.
  await name.fill("Demo Teacher Jr.");
  await department.fill("Arts");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved locally at" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Employee name")).toHaveValue("Demo Teacher Jr.");
  await expect(page.getByLabel("Department")).toHaveValue("Arts");
});

test("forms pass axe and fit 375", async ({ page }) => {
  await login(page, "faculty");
  for (const path of ["/forms", "/forms/form-leave"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((item) => item.impact === "serious" || item.impact === "critical").map((item) => `${path} ${item.id}`)).toEqual([]);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/forms", "/forms/form-leave"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(size[0], `${path} is ${size[0]} wide in ${size[1]}`).toBeLessThanOrEqual(size[1]);
  }
});

test("the scan pane is sticky on a large screen and static on a phone", async ({ page }) => {
  await login(page, "faculty");
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto("/forms/form-leave");
  const scan = page.getByRole("region", { name: "Scanned leave form" });
  await expect(scan).toBeVisible();
  expect(await scan.evaluate((node) => getComputedStyle(node).position)).toBe("sticky");
  // Scrolled well past the top, the scan is still in view.
  await page.evaluate(() => window.scrollTo(0, 300));
  const box = await scan.boundingBox();
  expect(box?.y ?? 9999).toBeLessThan(120);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await scan.evaluate((node) => getComputedStyle(node).position)).toBe("static");
});
