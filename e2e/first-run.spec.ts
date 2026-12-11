import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";
import { accountButton } from "./routes";

test.beforeEach(async ({ page }) => {
  await reset(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

const tips = (page: Page) => page.getByRole("region", { name: "Getting started" });
/** The chat home has drawn what comes from the server, so a missing strip is really missing. */
const chatHome = (page: Page) => expect(page.getByRole("heading", { name: "New in your library" })).toBeVisible();

test("the tip strip is dismissed once per account, kept by the server", async ({ page }) => {
  await login(page, "faculty");
  await expect(tips(page).getByRole("listitem")).toHaveText([/Ask/, /Open a source/, /Try Space/]);
  await tips(page).getByRole("button", { name: "Dismiss tips" }).click();
  await expect(tips(page)).toHaveCount(0);
  // The button is gone, so focus moves to the question box and not to the top of the page.
  await expect(page.locator("#composer")).toBeFocused();
  await accountButton(page.locator('[data-mp-id="sidebar"]')).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // As on another device: nothing the browser kept can be what hides it.
  await page.evaluate(() => window.localStorage.clear());
  await login(page, "faculty");
  await chatHome(page);
  await expect(tips(page)).toHaveCount(0);
  await login(page, "faculty-north");
  await chatHome(page);
  await expect(tips(page)).toBeVisible();
});

test("dismissing is idempotent, needs a session and a known key", async ({ page }) => {
  const dismiss = async (key: string) => (await page.request.post("/api/harness/me/dismiss", { data: { key } })).status();
  await page.context().clearCookies();
  expect(await dismiss("chat-tips")).toBe(401);
  await login(page, "faculty");
  expect(await dismiss("anything-else")).toBe(400);
  expect(await dismiss("chat-tips")).toBe(200);
  expect(await dismiss("chat-tips")).toBe(200);
  expect(((await (await page.request.get("/api/auth/me")).json()) as { dismissed: string[] }).dismissed).toEqual(["chat-tips"]);
});

test("an admin with an empty queue is asked for a first document, with a sample file", async ({ page }) => {
  await login(page, "admin-north");
  await page.goto("/admin/queue");
  await expect(page.getByRole("link", { name: "Review North roster scan (sample)" }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Upload your first document")).toHaveCount(0);
  const { items } = (await (await page.request.get("/api/harness/queue")).json()) as { items: { id: string; ocrText: string; metadata: object }[] };
  for (const item of items) {
    const rejected = await page.request.post(`/api/harness/queue/${item.id}/review`, { data: { action: "reject", reason: "other", ocrText: item.ocrText, metadata: item.metadata } });
    expect(rejected.ok()).toBeTruthy();
  }
  await page.reload();
  await expect(page.getByText("Upload your first document", { exact: true })).toBeVisible();
  const sample = page.getByRole("link", { name: "Download a sample file" });
  await expect(sample).toHaveAttribute("href", "/lesson/leave.pdf");
  const file = await page.request.get("/lesson/leave.pdf");
  expect(file.headers()["content-type"]).toContain("application/pdf");
});
