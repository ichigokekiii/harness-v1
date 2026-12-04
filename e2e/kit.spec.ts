import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
  await login(page, "faculty");
  await page.goto("/kit");
});

function area(page: Page) {
  return page.getByRole("region", { name: "Right-click area" });
}

function menu(page: Page) {
  return page.getByRole("menu", { name: "Edit actions" });
}

test.describe("Kit Menu", () => {
  test("opens at the pointer and stays inside the viewport", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    const view = page.viewportSize();
    if (!view) throw new Error("no viewport");
    await area(page).scrollIntoViewIfNeeded();
    const first = await area(page).boundingBox();
    if (!first) throw new Error("no box");

    // With the box near the top of the viewport there is room below and to the right: the menu's corner sits under the pointer.
    await page.evaluate((delta) => window.scrollBy(0, delta), first.y - 20);
    const top = await area(page).boundingBox();
    if (!top) throw new Error("no box");
    const near = { x: top.x + 20, y: top.y + 10 };
    await page.mouse.click(near.x, near.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    const open = await menu(page).boundingBox();
    if (!open) throw new Error("no menu box");
    expect(Math.abs(open.x - near.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(open.y - near.y)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();

    // With the box at the bottom of the viewport, a press near its right and bottom edges flips left and above and never leaves the viewport.
    await page.evaluate((delta) => window.scrollBy(0, delta), top.y + top.height - (view.height - 10));
    const box = await area(page).boundingBox();
    if (!box) throw new Error("no box");
    const far = { x: box.x + box.width - 10, y: box.y + box.height - 10 };
    await page.mouse.click(far.x, far.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    const flipped = await menu(page).boundingBox();
    if (!flipped) throw new Error("no menu box");
    expect(flipped.x).toBeGreaterThanOrEqual(0);
    expect(flipped.y).toBeGreaterThanOrEqual(0);
    expect(flipped.x + flipped.width).toBeLessThanOrEqual(view.width);
    expect(flipped.y + flipped.height).toBeLessThanOrEqual(view.height);
    expect(flipped.x + flipped.width).toBeLessThanOrEqual(far.x + 1);
    expect(flipped.y + flipped.height).toBeLessThanOrEqual(far.y + 1);
  });

  // Changed from "arrows skip disabled items": a disabled item is reached by the arrows (so its reason, attached with aria-describedby, can be read
  // from the keyboard) but Enter, Space and a click on it do nothing and leave the menu open.
  test("arrows reach disabled items, only Enter on an enabled one runs", async ({ page }) => {
    await area(page).scrollIntoViewIfNeeded();
    const box = await area(page).boundingBox();
    if (!box) throw new Error("no box");
    await page.mouse.click(box.x + 30, box.y + 30, { button: "right" });
    await expect(menu(page).getByRole("menuitem", { name: "Cut" })).toBeFocused();
    for (const name of ["Copy", "Paste", "Delete", "Duplicate"]) {
      await page.keyboard.press("ArrowDown");
      await expect(menu(page).getByRole("menuitem", { name })).toBeFocused();
    }
    const duplicate = menu(page).getByRole("menuitem", { name: "Duplicate" });
    await expect(duplicate).toHaveAttribute("aria-disabled", "true");
    // Enter and Space on the disabled item do nothing: the menu stays open, focus stays, no action ran.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await duplicate.click({ force: true });
    await expect(menu(page)).toBeVisible();
    await expect(duplicate).toBeFocused();
    await expect(page.getByText("No action yet")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(menu(page).getByRole("menuitemcheckbox", { name: "Show grid" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu(page).getByRole("menuitem", { name: "Cut" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(duplicate).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu(page).getByRole("menuitem", { name: "Delete" })).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(menu(page)).toBeHidden();
    await expect(page.getByText("Last action: Delete, 1 run")).toBeVisible();
  });

  test("a disabled item names its reason to a keyboard user who has focused it", async ({ page }) => {
    await area(page).scrollIntoViewIfNeeded();
    const box = await area(page).boundingBox();
    if (!box) throw new Error("no box");
    await page.mouse.click(box.x + 30, box.y + 30, { button: "right" });
    for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowDown");
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      const why = el?.getAttribute("aria-describedby");
      return { label: el?.getAttribute("data-label"), disabled: el?.getAttribute("aria-disabled"), reason: why ? document.getElementById(why)?.textContent : null };
    });
    expect(focused.disabled).toBe("true");
    expect(focused.reason).toBeTruthy();
  });

  test("Esc closes and returns focus", async ({ page }) => {
    const button = page.getByRole("button", { name: "Open edit menu" });
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await expect(menu(page).getByRole("menuitem", { name: "Cut" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(button).toBeFocused();

    await area(page).scrollIntoViewIfNeeded();
    const box = await area(page).boundingBox();
    if (!box) throw new Error("no box");
    await page.mouse.click(box.x + 30, box.y + 30, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(area(page)).toBeFocused();
  });

  test("axe finds nothing serious with it open", async ({ page }) => {
    await area(page).scrollIntoViewIfNeeded();
    const box = await area(page).boundingBox();
    if (!box) throw new Error("no box");
    await page.mouse.click(box.x + 30, box.y + 30, { button: "right" });
    await expect(menu(page)).toBeVisible();
    const results = await new AxeBuilder({ page }).include("[role=menu]").include("[role=region]").analyze();
    const serious = results.violations.filter((item) => item.impact === "serious" || item.impact === "critical");
    expect(serious.map((item) => `${item.id}: ${item.nodes.map((node) => node.target.join(" ")).join(", ")}`)).toEqual([]);
  });
});
