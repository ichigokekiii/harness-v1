import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

// Plan §3.0: v2 upgrades today's UI, it does not replace it. These shots lock the shell
// (sidebar + page header per role, the Space board chrome). A diff here must be a named,
// deliberate change: update the baseline in the same commit that makes it.
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"));
  await reset(page);
});

const roles = [
  { user: "faculty", path: "/library" },
  { user: "admin", path: "/admin/queue" },
  { user: "superadmin", path: "/super-admin" },
];

for (const { user, path } of roles) {
  test(`shell is unchanged for ${user}`, async ({ page }) => {
    await login(page, user);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // The nav badges load after the page does; the lock must see them.
    if (user === "superadmin") await expect(page.getByRole("link", { name: /^Accounts/ })).toContainText("1");
    await expect(page.locator("aside").first()).toHaveScreenshot(`${user}-sidebar.png`);
    const heading = page.getByRole("heading", { level: 1 }).first();
    await expect(heading).toBeVisible();
    await expect(page).toHaveScreenshot(`${user}-header.png`, { clip: { x: 260, y: 0, width: 1180, height: 140 } });
  });
}

test("faculty chat sidebar, with the Chat side of the pill active, is unchanged", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/chat");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("aside").first()).toHaveScreenshot("faculty-chat-sidebar.png");
});

test("space board chrome is unchanged", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/space/board-ecosystems");
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveScreenshot("space-board.png");
});
