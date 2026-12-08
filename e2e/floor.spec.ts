import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

test("no request leaves this machine", async ({ page }) => {
  const leaked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") leaked.push(url.href);
  });
  await reset(page);
  await login(page, "faculty");
  await page.getByLabel("Message").fill("What should Grade 7 study about ecosystems?");
  await page.getByRole("button", { name: "Send" }).click();
  expect(leaked).toEqual([]);
});

test("the theme toggle adds the dark class", async ({ page }) => {
  await reset(page);
  await login(page, "faculty");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
