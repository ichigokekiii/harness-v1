import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";
import { dragBy, seedBoard, shapeBox } from "./space-helpers";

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
test.describe("space selection", () => {});
test.describe("space keys", () => {});
test.describe("space save", () => {});
