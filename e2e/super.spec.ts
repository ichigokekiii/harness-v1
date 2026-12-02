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
