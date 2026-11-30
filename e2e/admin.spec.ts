import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

/* Plan §5.2 (Home) and §5.4 (review loop) acceptance. */

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("Nav badges", () => {
  test("badges show waiting pages, pending sign-ups and open tickets", async ({ page }) => {
    await login(page, "admin");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "OCR review 12 waiting" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "People 2 pending" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Tickets 4 open" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Activity" })).toHaveCount(0);
  });

  test("after one approval the badge, Home and the queue all read 11", async ({ page }) => {
    await login(page, "admin");
    const status = await page.evaluate(async () => {
      const item = (await (await fetch("/api/harness/queue/queue-annex")).json()).item;
      const response = await fetch("/api/harness/queue/queue-annex/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", ocrText: item.ocrText, metadata: item.metadata }),
      });
      return response.status;
    });
    expect(status).toBe(200);
    await page.goto("/admin");
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "OCR review 11 waiting" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Waiting for review/ })).toContainText("11");
    await expect(page.getByText("11 pages waiting now.")).toBeVisible();
    const queue = await page.evaluate(async () => (await (await fetch("/api/harness/queue")).json()).items.length);
    expect(queue).toBe(11);
  });

  test("the old Activity address lands on Home", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/activity");
    await expect(page).toHaveURL(/\/admin$/);
  });
});

test.describe("Home", () => {
  test("waiting shows 12 and the age table sums to 12", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    const tile = page.getByRole("link", { name: /Waiting for review/ });
    await expect(tile).toContainText("12");
    const table = page.locator("table", { has: page.locator("caption", { hasText: "Pages waiting for review by age" }) });
    const cells = await table.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll("td")].reduce((sum, cell) => sum + Number.parseInt(cell.textContent ?? "0", 10), 0)),
    );
    expect(cells.reduce((sum, value) => sum + value, 0)).toBe(12);
  });

  test("the range drives the comparison on every KPI", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByText("in the previous 7 days").first()).toBeVisible();
    await page.getByRole("button", { name: "30 days" }).click();
    await expect(page.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("30 days ago")).toBeVisible();
    await expect(page.getByText("in the previous 30 days").first()).toBeVisible();
    await expect(page.getByText("in the previous 7 days")).toHaveCount(0);
  });

  test("every tile link opens a page with its heading", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Review queue by age" })).toBeVisible();
    const hrefs = await page
      .locator("#content a[href^='/admin'], #content a[href^='/eval']")
      .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href") ?? ""))]);
    expect(hrefs.length).toBeGreaterThan(10);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }), href).toBeVisible();
      expect(new URL(page.url()).pathname, href).toBe(new URL(href, page.url()).pathname);
    }
  });

  test("an unanswerable question shows up as a gap", async ({ page }) => {
    await login(page, "faculty");
    await page.getByLabel("Message").fill("Where is the robotics club room?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("No reliable passage")).toBeVisible();
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByText("Where is the robotics club room?").first()).toBeVisible();
    await expect(page.getByText("91 of 101 answered with a source")).toBeVisible();
  });

  test("Create ticket files one ticket per topic", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    await page.getByRole("button", { name: "Create ticket for PE uniform policy" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Opened a ticket for PE uniform policy." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Upload document for PE uniform policy" })).toBeVisible();
    const again = await page.evaluate(async () => {
      const response = await fetch("/api/harness/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: "PE uniform policy" }) });
      return response.status;
    });
    expect(again).toBe(409);
    const open = await page.evaluate(async () => (await (await fetch("/api/harness/counts")).json()).tickets);
    expect(open).toBe(5);
  });
});
