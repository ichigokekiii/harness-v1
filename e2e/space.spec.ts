import { expect, test, type Page } from "@playwright/test";
import type { Shape } from "../src/lib/domain";
import { login, reset } from "./helpers";
import { dragBy, seedBoard, shapeBox, shapeBoxById } from "./space-helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("space harness", () => {
  test("a seeded Freeform board shows both rects and a drag moves one", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [
      { x: 80, y: 80, text: "Card A" },
      { x: 360, y: 80, text: "Card B" },
    ]);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();

    const a = await shapeBox(page, "Card A");
    const b = await shapeBox(page, "Card B");
    expect(a.width).toBeGreaterThan(0);
    expect(b.x).toBeGreaterThan(a.x);

    const x = page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position");
    await expect(x).toHaveValue("80");
    await dragBy(page, { x: a.x + a.width / 2, y: a.y + a.height / 2 }, { x: a.x + a.width / 2 + 60, y: a.y + a.height / 2 });
    await expect(x).not.toHaveValue("80");
    expect(Number(await x.inputValue())).toBeGreaterThan(80);
    expect((await shapeBox(page, "Card A")).x).toBeGreaterThan(a.x);
  });
});

// Later Phase 4a tasks fill these.
const cards: Partial<Shape>[] = [
  { x: 80, y: 80, text: "Card A" },
  { x: 360, y: 80, text: "Card B" },
  { x: 80, y: 260, text: "Card C" },
  { kind: "frame", x: 360, y: 260, w: 240, h: 140 },
  { kind: "text", parentId: "seed-4", x: 12, y: 12, w: 100, h: 30, text: "Inner note", fill: "transparent" },
];

test.describe("space selection", () => {
  async function open(page: Page) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, cards);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return page.getByRole("region", { name: "Canvas" });
  }

  test("Shift-click adds a second shape and again removes it", async ({ page }) => {
    const canvas = await open(page);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
    await expect(inspector).not.toContainText("objects selected");

    await canvas.locator('[data-shape-id="seed-2"]').click({ modifiers: ["Shift"] });
    await expect(inspector.getByText("2 objects selected")).toBeVisible();
    await expect(inspector.getByText("Edit one object to see its fields.")).toBeVisible();
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);

    await canvas.locator('[data-shape-id="seed-2"]').click({ modifiers: ["Shift"] });
    await expect(inspector).not.toContainText("objects selected");
    await expect(inspector.getByLabel("X position")).toHaveValue("80");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
  });

  test("Layers rows follow every selected id, and Shift toggles", async ({ page }) => {
    await open(page);
    await page.getByRole("tab", { name: "Layers" }).click();
    const rows = page.getByRole("button", { name: /^Layer /, pressed: true });
    await expect(rows).toHaveCount(1);
    await page.getByRole("button", { name: "Layer rect" }).nth(2).click({ modifiers: ["Shift"] });
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("2 objects selected")).toBeVisible();
    await page.getByRole("button", { name: "Layer rect" }).nth(2).click({ modifiers: ["Shift"] });
    await expect(rows).toHaveCount(1);
  });

  test("Cmd+A selects every top-level object", async ({ page }) => {
    const canvas = await open(page);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await page.keyboard.press("ControlOrMeta+A");
    await expect(inspector.getByText("4 objects selected")).toBeVisible();
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(4);
    await expect(canvas.locator('[data-shape-id="seed-5"]')).not.toHaveAttribute("data-selected", "true");
    // preventDefault: the browser did not select the page text.
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  });

  test("Delete removes every selected object and Undo brings them back", async ({ page }) => {
    const canvas = await open(page);
    await canvas.locator('[data-shape-id="seed-2"]').click({ modifiers: ["Shift"] });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);
    await page.keyboard.press("Delete");
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveCount(0);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveCount(0);
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveCount(1);
    await page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Undo" }).click();
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveCount(1);
  });

  test("the phone view stays read-only", async ({ page }) => {
    const canvas = await open(page);
    // One real edit first, so Undo has a step to take if the keys were not gated.
    const a = await shapeBoxById(page, "seed-1");
    await dragBy(page, { x: a.x + a.width / 2, y: a.y + a.height / 2 }, { x: a.x + a.width / 2 + 60, y: a.y + a.height / 2 });
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).not.toHaveValue("80");
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();

    const before = { a: await shapeBoxById(page, "seed-1"), b: await shapeBoxById(page, "seed-2") };
    const same = async () => {
      expect(await shapeBoxById(page, "seed-1")).toEqual(before.a);
      expect(await shapeBoxById(page, "seed-2")).toEqual(before.b);
      await expect(canvas.locator('[data-shape-id]')).toHaveCount(5);
    };

    await page.keyboard.press("Delete");
    await same();
    await page.keyboard.press("ControlOrMeta+Z");
    await same();
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await same();
    await page.keyboard.press("ControlOrMeta+Y");
    await same();
    await page.keyboard.press("ControlOrMeta+A");
    await same();
    await dragBy(page, { x: before.a.x + before.a.width / 2, y: before.a.y + before.a.height / 2 }, { x: before.a.x + before.a.width / 2 + 40, y: before.a.y + before.a.height / 2 + 30 });
    await same();
  });
});
test.describe("space keys", () => {});
test.describe("space save", () => {});
