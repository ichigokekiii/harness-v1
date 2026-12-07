import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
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

const routes: { user: string; path: string }[] = [
  { user: "admin", path: "/admin" },
  { user: "admin", path: "/admin/queue" },
  { user: "admin", path: "/admin/queue/queue-worksheet" },
  { user: "admin", path: "/admin/queue/queue-memo" },
  { user: "admin", path: "/admin/documents" },
  { user: "admin", path: "/admin/people" },
  { user: "admin", path: "/admin/tickets" },
  { user: "admin", path: "/admin/audit" },
  { user: "admin", path: "/eval" },
  { user: "superadmin", path: "/super-admin" },
  { user: "superadmin", path: "/super-admin/health" },
  { user: "superadmin", path: "/super-admin/institutions" },
  { user: "superadmin", path: "/super-admin/institutions/inst-north" },
  { user: "superadmin", path: "/super-admin/accounts" },
  { user: "superadmin", path: "/super-admin/audit" },
  { user: "faculty", path: "/library" },
  { user: "faculty", path: "/library/doc-ecosystems" },
  { user: "faculty", path: "/space/board-ecosystems" },
  { user: "faculty", path: "/forms/form-leave" },
  { user: "faculty", path: "/settings" },
];

async function visitAll(page: Page, check: (path: string) => Promise<void>) {
  let user = "";
  for (const route of routes) {
    if (route.user !== user) {
      await login(page, route.user);
      user = route.user;
    }
    await page.goto(route.path);
    await page.waitForLoadState("networkidle");
    await check(route.path);
  }
}

test("changed routes have no serious axe violations", async ({ page }) => {
  test.setTimeout(120_000);
  const found: string[] = [];
  await visitAll(page, async (path) => {
    const results = await new AxeBuilder({ page }).analyze();
    for (const item of results.violations) {
      if (item.impact === "serious" || item.impact === "critical") {
        found.push(`${path} ${item.id}: ${item.nodes.map((node) => node.target.join(" ")).join(", ")}`);
      }
    }
  });
  expect(found).toEqual([]);
});

test("changed routes fit a 375px phone", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 812 });
  const wide: string[] = [];
  await visitAll(page, async (path) => {
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (size[0] > size[1]) wide.push(`${path} ${size[0]}>${size[1]}`);
  });
  expect(wide).toEqual([]);
});
