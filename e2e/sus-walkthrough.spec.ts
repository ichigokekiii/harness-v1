// docs/sus-walkthrough.md, run without a mouse: Tab to each control, then Enter, Space, the arrows or typing.
// No click, no fill, no focus(): each of those reaches a control that Tab cannot.
import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { demoPassword, reset } from "./helpers";

const walkthrough = () => readFileSync("docs/sus-walkthrough.md", "utf8");

/** Presses Tab until `target` has focus. `name` is what the walkthrough calls it, in bold, so the two cannot drift apart. */
async function tabTo(page: Page, target: Locator, name: string) {
  expect(walkthrough(), `the walkthrough names ${name}`).toContain(`**${name}**`);
  await expect(target).toBeEnabled();
  for (let press = 0; press < 120; press += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((node) => node === document.activeElement)) return;
  }
  throw new Error(`Tab never reaches ${name}`);
}

async function signIn(page: Page, username: string) {
  await page.goto("/login");
  // The card is faded in by hydration. Typing before that is lost.
  await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
  await tabTo(page, page.getByLabel("Username"), "Username");
  await page.keyboard.type(username);
  await tabTo(page, page.getByLabel("Password"), "Password");
  await page.keyboard.type(demoPassword);
  await page.keyboard.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await reset(page);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("the walkthrough prints no password", () => {
  expect(walkthrough().includes(demoPassword), "the demo password is in the walkthrough").toBe(false);
});

test("the drafting walkthrough, keyboard only: a Space template to a PPTX file", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, "faculty");
  await expect(page).toHaveURL(/\/chat$/);
  await tabTo(page, page.getByRole("navigation", { name: "Chat or Space" }).getByRole("link", { name: "Space" }), "Space");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/space$/);

  await tabTo(page, page.getByRole("region", { name: "Start from a template" }).getByRole("button", { name: /^Exit ticket/ }), "Exit ticket");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/space\/.+/);

  const tiles = page.getByRole("listbox", { name: "Slides" }).getByRole("option");
  await expect(tiles).toHaveCount(4);
  await tabTo(page, tiles.first(), "Exit ticket");
  await page.keyboard.press("ArrowRight");
  await expect(tiles.nth(1)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tiles.nth(1)).toHaveAttribute("aria-selected", "true");

  const words = page.getByRole("complementary", { name: "Inspector" }).getByRole("textbox", { name: "Text", exact: true });
  await tabTo(page, words, "Text");
  // To the end of the last line, wherever the caret came in.
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "End"]) await page.keyboard.press(key);
  await page.keyboard.type(" Give one example.");
  await expect(words).toHaveValue("Check 1: recall\nWrite one thing you learned today. Give one example.");

  const unsaved = page.getByText("Edits since last save");
  await expect(unsaved).toBeVisible();
  await tabTo(page, page.getByRole("button", { name: "Save", exact: true }), "Save");
  await page.keyboard.press("Enter");
  await expect(unsaved).toBeHidden();

  const present = page.getByRole("button", { name: "Present", exact: true });
  await tabTo(page, present, "Present");
  await page.keyboard.press("Enter");
  const show = page.getByRole("dialog", { name: "Present" });
  const counter = show.locator("[data-present-counter]");
  await expect(counter).toContainText("4");
  const first = await counter.innerText();
  await page.keyboard.press("ArrowRight");
  await expect(counter).not.toHaveText(first);
  await page.keyboard.press("Escape");
  await expect(show).toBeHidden();

  await tabTo(page, page.getByRole("button", { name: "Export sample deck as PPTX" }), "PPTX");
  const file = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  expect((await file).suggestedFilename()).toBe("Exit ticket (sample).pptx");
});

test("the timed pairs on Eval, keyboard only: paper cards first, then the app's, then the CSV", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "admin");
  await expect(page).toHaveURL(/\/admin$/);
  await tabTo(page, page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Eval" }), "Eval");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/eval$/);
  await tabTo(page, page.getByLabel("Participant id, optional"), "Participant id, optional");
  await page.keyboard.type("P01");

  for (const arm of ["paper", "Tabi"]) {
    for (const pair of [1, 2, 3, 4, 5]) {
      const card = page.getByRole("listitem").filter({ hasText: `Pair ${pair}, ${arm}` });
      await tabTo(page, card.getByRole("button", { name: "Start" }), "Start");
      await page.keyboard.press("Enter");
      await expect(card).toContainText("Running");
      await tabTo(page, card.getByRole("button", { name: "Success" }), "Success");
      await page.keyboard.press("Enter");
      await expect(card).toContainText("Success, score 1");
      await expect(page.getByText(`Recorded a success on Pair ${pair}, ${arm}.`)).toBeVisible();
    }
  }

  await tabTo(page, page.getByRole("link", { name: "Export CSV" }), "Export CSV");
  const file = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  const rows = readFileSync(await (await file).path(), "utf8").split("\n").slice(1);
  expect(rows).toHaveLength(10);
  for (const row of rows) expect(row).toMatch(/^task-\d-(baseline|harness),\d,(baseline|harness),success,1,\d+,"",P01$/);
});
