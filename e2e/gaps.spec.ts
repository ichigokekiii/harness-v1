import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";
import { openSlide } from "./space-helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test("an attendance question cites the 2025 memo", async ({ page }) => {
  await login(page, "faculty");
  await page.getByLabel("Message").fill("How many absences start an attendance review?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: /Source 1/ }).last().click();
  await expect(page.getByText("Attendance memo 2025 (sample)").first()).toBeVisible();
});

test("people does not list the super admin", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/people");
  await expect(page.getByRole("table", { name: "Active people" })).toContainText("Demo Teacher");
  await expect(page.getByText("Demo Operator")).toHaveCount(0);
});

test("the queue review page shows the scan with alt text", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/queue/queue-worksheet");
  const scan = page.locator("#content img").first();
  await expect(scan).toBeVisible();
  await expect(scan).toHaveAttribute("alt", /\S/);
});

test("super admin health shows Running pills and no percent bars", async ({ page }) => {
  await login(page, "superadmin");
  await page.goto("/super-admin/health");
  await expect(page.getByText("Running").first()).toBeVisible();
  await expect(page.locator("#content").getByText(/\d+\s*%/)).toHaveCount(0);
  await expect(page.locator("#content [role=progressbar], #content [role=meter], #content progress, #content meter")).toHaveCount(0);
});

test("a selected Space object shows the inspector", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/space/board-ecosystems");
  await openSlide(page, /Show, don't tell/);
  await page.getByRole("button", { name: /^Show, don't tell/ }).click();
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByLabel("X position")).toBeVisible();
});
