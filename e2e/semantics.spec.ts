import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

// What the audit in a11y.spec.ts cannot see: how the skip link behaves, how errors are tied to their fields, the
// titles of the two screens with no route, and a clean hydration.

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test("the skip link shows when focused and moves Tab into the page's main", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("clip-path", "none");
  const onTop = await skip.evaluate((link) => {
    const box = link.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === link;
  });
  expect(onTop).toBe(true);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("main").locator(":focus")).toHaveCount(1);
});

test("the password fields in Settings say which password they take", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/settings");
  await expect(page.getByLabel("Current password")).toHaveAttribute("autocomplete", "current-password");
  await expect(page.getByLabel("New password")).toHaveAttribute("autocomplete", "new-password");
});

test("a login error is tied to its field and announced", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
  const username = page.getByRole("textbox", { name: "Username", exact: true });
  const password = page.getByLabel("Password", { exact: true });
  await expect(username).not.toHaveAttribute("aria-invalid", "true");
  // The live region is there before there is anything to say.
  await expect(page.locator('form [aria-live="polite"]')).toHaveCount(2);
  await page.getByRole("button", { name: "Log in" }).click();
  for (const [field, message] of [[username, "Enter a username."], [password, "Enter a password."]] as const) {
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(message);
    await expect(page.locator('form [aria-live="polite"]').filter({ hasText: message })).toBeVisible();
  }
  // The error is not part of the field's name.
  await expect(username).toBeVisible();
  await username.fill("nobody");
  await password.fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  const refused = "That username and password did not match.";
  await expect(page.getByRole("alert").filter({ hasText: refused })).toBeVisible();
  for (const field of [username, password]) {
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(refused);
  }
});

test("a Google sign-in failure does not mark the username or password", async ({ page }) => {
  await page.goto("/login?error=google");
  await expect(page.getByRole("alert").filter({ hasText: "Google sign-in is not set up" })).toBeVisible();
  await expect(page.locator("form [aria-invalid=true]")).toHaveCount(0);
});

test("register errors are tied to their fields, and the waiting message has a real apostrophe", async ({ page }) => {
  await page.goto("/register");
  const submit = page.getByRole("button", { name: "Create account" });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await expect(page.locator('form [aria-live="polite"]')).toHaveCount(4);
  // Pressed again until hydrated: before that the button submits the plain form.
  await expect(async () => {
    await submit.click();
    await expect(field("Name")).toHaveAttribute("aria-invalid", "true", { timeout: 1000 });
  }).toPass();
  for (const [name, message] of [["Name", "Enter your name."], ["Username", "Choose a username."], ["Email", "Enter a valid email."], ["Password", "Use at least 6 characters."]] as const) {
    await expect(field(name)).toHaveAttribute("aria-invalid", "true");
    await expect(field(name)).toHaveAccessibleDescription(message);
  }
  await field("Name").fill("Nia Match");
  await field("Username").fill("faculty");
  await field("Email").fill("nia@northdemo.test");
  await field("Password").fill("sample-words");
  await submit.click();
  const taken = "That username or email is already in use.";
  await expect(page.getByRole("alert").filter({ hasText: taken })).toBeVisible();
  for (const name of ["Username", "Email"]) {
    await expect(field(name)).toHaveAttribute("aria-invalid", "true");
    await expect(field(name)).toHaveAccessibleDescription(taken);
  }
  await expect(field("Name")).not.toHaveAttribute("aria-invalid", "true");
  await field("Username").fill("nia");
  await submit.click();
  await expect(page.getByRole("status").filter({ hasText: "Your account is waiting." })).toHaveText("Your account is waiting. You can sign in after your school's admin approves it.");
});

test("sign-in hydrates cleanly with reduced motion", async ({ page }) => {
  const mismatches: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text())) mismatches.push(message.text().slice(0, 120));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
  expect(mismatches).toEqual([]);
});

test("the not-found screen names itself", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Page not found");
  await expect(page.getByRole("main").getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("the error screen names itself over the page that failed", async ({ page }) => {
  await login(page, "faculty");
  // A reply of the wrong shape makes the Forms list throw while it draws.
  await page.route("**/api/harness/forms", (route) => route.fulfill({ json: {} }));
  await page.goto("/forms");
  await expect(page.getByRole("main").getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page).toHaveTitle("Something went wrong");
});

test("the grey-box route is gone", async ({ page }) => {
  const response = await page.goto("/wireframes");
  expect(response?.status()).toBe(404);
});

test("settings shows both password errors and ties each to its field", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/settings");
  await expect(page.getByText("Demo Teacher").first()).toBeVisible();
  const current = page.getByLabel("Current password");
  const next = page.getByLabel("New password");
  const save = page.getByRole("button", { name: "Update password" });
  await save.click();
  await expect(current).toHaveAttribute("aria-invalid", "true");
  await expect(current).toHaveAccessibleDescription("Enter the current password.");
  await expect(next).toHaveAttribute("aria-invalid", "true");
  await expect(next).toHaveAccessibleDescription("Use at least 6 characters.");
  await expect(page.getByText("Enter the current password.")).toBeVisible();

  await current.fill("wrong sample words");
  await next.fill("new sample words");
  await save.click();
  const refused = "The current password is wrong.";
  await expect(page.getByRole("alert").filter({ hasText: refused })).toBeVisible();
  await expect(current).toHaveAttribute("aria-invalid", "true");
  await expect(current).toHaveAccessibleDescription(refused);
  await expect(next).not.toHaveAttribute("aria-invalid", "true");

  // A request that never arrives says nothing about what was typed.
  await page.route("**/api/harness/settings/password", (route) => route.abort());
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: /fetch/i })).toBeVisible();
  await expect(page.locator("form [aria-invalid=true]")).toHaveCount(0);
});

test("a pending or declined account, or a lost request, marks no login field", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
  await page.getByLabel("Username").fill("sample");
  await page.getByLabel("Password").fill("sample words");
  const messages = ["Your school's admin still needs to approve this account.", "Your school's admin declined this account."];
  for (const error of messages) {
    await page.route("**/api/auth/login", (route) => route.fulfill({ status: 403, json: { error } }));
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: error })).toBeVisible();
    await expect(page.locator("form [aria-invalid=true]")).toHaveCount(0);
  }
  await page.route("**/api/auth/login", (route) => route.abort());
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /fetch/i })).toBeVisible();
  await expect(page.locator("form [aria-invalid=true]")).toHaveCount(0);
});

test("login says where it runs", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("Runs on your school's server", { exact: true })).toBeVisible();
});
