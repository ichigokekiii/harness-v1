import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

/* Phase 2: the super admin. Each test asserts what a person sees or what the API returns. */

async function api<T = unknown>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ([m, p, b]) => {
      const response = await fetch(`/api/harness/${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
      const text = await response.text();
      return { status: response.status, data: (text ? JSON.parse(text) : {}) as T };
    },
    [method, path, body] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("Accounts", () => {
  test("the Accounts badge counts sign-ups with no school", async ({ page }) => {
    await login(page, "superadmin");
    const link = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: /^Accounts/ });
    await expect(link).toContainText("1");
    await expect(link).toContainText("without a school");
  });

  test("a sign-up with no school must get one before approval", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/accounts");
    const row = page.getByRole("row", { name: /Kai Sample/ });
    await row.getByRole("button", { name: /^Approve/ }).click();
    await expect(page.getByRole("dialog", { name: /Approve Kai Sample/ })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Approve" })).toBeDisabled();
    const refused = await api(page, "POST", "accounts/user-kai/approve", {});
    expect(refused.status).toBe(400);
  });

  test("approving into a school lets the person sign in there", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/accounts");
    await page.getByRole("row", { name: /Kai Sample/ }).getByRole("button", { name: /^Approve/ }).click();
    await page.getByRole("dialog").getByLabel("School").selectOption({ label: "North Demo School" });
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Approved Kai Sample for North Demo School.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: /^Accounts/ })).not.toContainText("without a school");
    await login(page, "kai");
    await expect(page).toHaveURL(/\/chat/);
    await login(page, "admin-north");
    await page.goto("/admin/people");
    await expect(page.getByRole("table", { name: "Active people" })).toContainText("Kai Sample");
  });

  test("the super admin can decline another school's sign-up (D8)", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/accounts");
    await page.getByRole("tab", { name: /All pending/ }).click();
    await page.getByRole("row", { name: /Juan Demo/ }).getByRole("button", { name: /^Decline/ }).click();
    await expect(page.getByRole("dialog", { name: "Decline Juan Demo's sign-up?" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Decline sign-up" }).click();
    await expect(page.getByText("Declined Juan Demo's sign-up.")).toBeVisible();
    await login(page, "admin");
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "People 1 pending" })).toBeVisible();
  });

  test("a sign-up the school admin already decided is refused", async ({ page }) => {
    await login(page, "admin");
    expect((await api(page, "POST", "people/user-maria/approve", { role: "faculty" })).status).toBe(200);
    await login(page, "superadmin");
    const second = await api<{ error: string }>(page, "POST", "accounts/user-maria/approve", { institutionId: "inst-sample", role: "faculty" });
    expect(second.status).toBe(409);
    expect(second.data.error).toBe("That sign-up was already decided.");
  });

  test("moving a sign-up hands it to that school's admin", async ({ page }) => {
    await login(page, "superadmin");
    const moved = await api(page, "POST", "accounts/user-rosa-north/move", { institutionId: "inst-sample", role: "faculty" });
    expect(moved.status).toBe(200);
    await login(page, "admin");
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "People 3 pending" })).toBeVisible();
    await page.goto("/admin/people?tab=pending");
    await expect(page.getByRole("table", { name: "Pending people" })).toContainText("Rosa Placeholder");
  });

  test("register matches the email to a school, or leaves it with none", async ({ page }) => {
    const register = (name: string, username: string, email: string) => api(page, "POST", "../auth/register", { name, username, email, password: "123456" });
    await page.goto("/login");
    expect((await register("Nia Match", "nia", "nia@northdemo.test")).status).toBe(200);
    expect((await register("Zed Nomatch", "zed", "zed@example.test")).status).toBe(200);
    await login(page, "admin-north");
    await page.goto("/admin/people?tab=pending");
    await expect(page.getByRole("table", { name: "Pending people" })).toContainText("Nia Match");
    await login(page, "superadmin");
    const list = await api<{ accounts: { name: string; institutionId: string | null }[] }>(page, "GET", "accounts");
    expect(list.data.accounts.find((row) => row.name === "Zed Nomatch")?.institutionId).toBeNull();
    await page.context().clearCookies();
    await page.goto("/register");
    await page.getByLabel("Name", { exact: true }).fill("Yan Nomatch");
    await page.getByLabel("Username").fill("yan");
    await page.getByLabel("Email").fill("yan@example.test");
    await page.getByLabel("Password").fill("123456");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("status").filter({ hasText: "platform admin" })).toBeVisible();
  });
});

test.describe("Health", () => {
  test("each service shows its last day of checks and last error, with no percent", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/health");
    await expect(page.getByText("Up for 23 of the last 24 hourly checks.")).toBeVisible();
    await expect(page.getByText(/Simulated: the OCR worker restarted\./)).toBeVisible();
    await expect(page.getByText("Up for 24 of the last 24 hourly checks.").first()).toBeVisible();
    await expect(page.locator("#content").getByText(/\d+\s*%/)).toHaveCount(0);
  });

  test("the demo toggle only appears with ?demo=1", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/health");
    await expect(page.getByRole("button", { name: /^Mark / })).toHaveCount(0);
    await page.goto("/super-admin/health?demo=1");
    await page.getByRole("button", { name: "Mark OCR down" }).click();
    await expect(page.getByText("Marked OCR as down.")).toBeVisible();
    const row = page.getByRole("listitem").filter({ hasText: "OCR" }).first();
    await expect(row).toContainText("Down");
    const table = row.getByRole("table", { name: "OCR, last 24 hours" });
    await expect(table.getByRole("row").last()).toContainText("Down");
  });

  test("the chat still shows the degraded banner after the model is marked down (TC6)", async ({ page }) => {
    await login(page, "faculty");
    expect((await api(page, "PUT", "health", { model: "down" })).status).toBe(200);
    await page.goto("/chat/thread-ecosystems");
    await expect(page.getByText(/offline|search only/i).first()).toBeVisible();
  });
});

test.describe("Overview", () => {
  test("the four tiles reconcile with the school table", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin");
    const tiles = page.locator("#content");
    await expect(tiles.getByText("Pages waiting").first()).toBeVisible();
    await expect(tiles.getByRole("link", { name: /Pages waiting/ })).toContainText("17");
    await expect(tiles.getByRole("link", { name: /Answered with a source/ })).toContainText("90%");
    await expect(tiles.getByRole("link", { name: /Answered with a source/ })).toContainText("112 of 125");
    await expect(tiles.getByText("5 of 6")).toBeVisible();
    await expect(tiles.getByRole("link", { name: /Unassigned sign-ups/ })).toContainText("1");
    const table = page.getByRole("table", { name: "Schools that need attention" });
    await expect(table.getByRole("row", { name: /North Demo School/ })).toContainText("5");
    await expect(table.getByRole("row", { name: /Sample Academy/ })).toContainText("12");
  });

  test("North Demo School sorts first with two flags", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin");
    const rows = page.getByRole("table", { name: "Schools that need attention" }).locator(":scope > tbody > tr");
    await expect(rows.nth(0)).toContainText("North Demo School");
    await expect(rows.nth(0)).toContainText("Answer rate low");
    await expect(rows.nth(0)).toContainText("Admin inactive 6 days");
    await expect(rows.nth(1)).toContainText("Oldest page 9 days");
  });

  test("a school row opens its detail", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin");
    await page.getByRole("table", { name: "Schools that need attention" }).getByRole("link", { name: "North Demo School" }).click();
    await expect(page).toHaveURL(/\/super-admin\/institutions\/inst-north$/);
    await expect(page.getByRole("heading", { level: 1, name: "North Demo School" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Upload document" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Create ticket/ })).toHaveCount(0);
  });

  test("after North approves a page, every count reads 16", async ({ page }) => {
    await login(page, "admin-north");
    const queue = await api<{ items: { id: string; confidence: number }[] }>(page, "GET", "queue");
    const target = queue.data.items.find((item) => item.confidence === 93);
    expect(target).toBeTruthy();
    const item = await api<{ item: { ocrText: string; metadata: unknown } }>(page, "GET", `queue/${target!.id}`);
    expect((await api(page, "POST", `queue/${target!.id}/review`, { action: "approve", ocrText: item.data.item.ocrText, metadata: item.data.item.metadata })).status).toBe(200);
    await login(page, "superadmin");
    await page.goto("/super-admin");
    await expect(page.getByRole("link", { name: /Pages waiting/ })).toContainText("16");
    await expect(page.getByRole("table", { name: "Schools that need attention" }).getByRole("row", { name: /North Demo School/ })).toContainText("4");
    await page.goto("/super-admin/institutions/inst-north");
    await expect(page.locator("#content")).toContainText(/Waiting for review\s*4\s*pages/);
  });

  test("a down service shows a banner", async ({ page }) => {
    await login(page, "superadmin");
    expect((await api(page, "PUT", "health", { ocr: "down" })).status).toBe(200);
    await page.goto("/super-admin");
    await expect(page.getByRole("alert").filter({ hasText: "OCR is down" })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "OCR" }).first()).toContainText("Down");
  });
});

test.describe("API", () => {
  test("overview and institutions agree", async ({ page }) => {
    await login(page, "superadmin");
    const overview = await api<{ totals: { waiting: number }; schools: { waiting: { total: number } }[] }>(page, "GET", "overview");
    const list = await api<{ institutions: { waiting: { total: number } }[] }>(page, "GET", "institutions");
    const sum = list.data.institutions.reduce((total, row) => total + row.waiting.total, 0);
    expect(overview.data.totals.waiting).toBe(sum);
    expect(sum).toBe(17);
  });

  test("an unknown school is not found", async ({ page }) => {
    await login(page, "superadmin");
    expect((await api(page, "GET", "institutions/inst-nope")).status).toBe(404);
    expect((await api(page, "GET", "institutions/inst-north?days=5")).status).toBe(400);
  });

  test("only the super admin can read the overview", async ({ page }) => {
    await login(page, "admin");
    expect((await api(page, "GET", "overview")).status).toBe(403);
    expect((await api(page, "GET", "institutions")).status).toBe(403);
  });
});

test.describe("Institutions", () => {
  test("lists both schools and opens a detail", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/institutions");
    const table = page.getByRole("table", { name: "Institutions" });
    await expect(table).toContainText("Sample Academy");
    await expect(table).toContainText("North Demo School");
    await table.getByRole("link", { name: "Sample Academy" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Sample Academy" })).toBeVisible();
    await expect(page.locator("#content")).toContainText(/Waiting for review\s*12\s*pages/);
    await expect(page.getByRole("link", { name: /Waiting for review/ })).toHaveCount(0);
  });

  test("a school's audit link is filtered to that school", async ({ page }) => {
    await login(page, "superadmin");
    await page.goto("/super-admin/audit?school=inst-north");
    await expect(page.getByRole("combobox", { name: "School" })).toHaveValue("inst-north");
    await expect(page.getByRole("table", { name: "Audit events" }).first()).not.toContainText("Sample Academy");
  });
});

test("health that cannot load says so, and Try again loads it", async ({ page }) => {
  await login(page, "superadmin");
  await page.route("**/api/harness/health", (route) => route.abort());
  await page.goto("/super-admin/health");
  // The query client retries three times before it gives up, about seven seconds.
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load this" });
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await page.unroute("**/api/harness/health");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Up for 23 of the last 24 hourly checks.").first()).toBeVisible();
});
