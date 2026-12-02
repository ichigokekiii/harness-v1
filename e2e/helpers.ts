import { expect, type Page } from "@playwright/test";

export async function reset(page: Page) {
  const response = await page.request.post("/api/harness/reset");
  expect(response.ok()).toBeTruthy();
}

export async function login(page: Page, username: string) {
  // Leave the app first: a pending request on the old page gets a 401 once the cookie is gone, and the app
  // redirects to /login while this goto is running.
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("123456");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
