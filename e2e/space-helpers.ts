import { expect, type Page } from "@playwright/test";
import type { Shape } from "../src/lib/domain";

const blank = {
  kind: "rect",
  x: 0,
  y: 0,
  w: 120,
  h: 80,
  text: "",
  fill: "#ffffff",
  color: "#1a1a18",
  fontSize: 16,
  fontWeight: 400,
  align: "left",
  opacity: 1,
  radius: 0,
  stroke: "#e6e4de",
  slide: false,
} satisfies Omit<Shape, "id">;

/**
 * Creates a board holding exactly `shapes` (rects and text only, so `nestParts` leaves them alone) and returns its id.
 * `POST boards` makes one frame, so the exact list is PUT right after, as a checkpoint so the saved version is the exact list too. Call after `login`, before `page.goto`.
 */
export async function seedBoard(page: Page, shapes: Partial<Shape>[], opts: { mode?: "freeform" | "slides"; title?: string } = {}): Promise<string> {
  const created = await page.request.post("/api/harness/boards", { data: { title: opts.title ?? "Test board", prompt: "Test board" } });
  expect(created.ok()).toBeTruthy();
  const { boardId } = (await created.json()) as { boardId: string };
  const full: Shape[] = shapes.map((shape, index) => ({ ...blank, id: `seed-${index + 1}`, ...shape }));
  const saved = await page.request.put(`/api/harness/boards/${boardId}`, { data: { mode: opts.mode ?? "freeform", shapes: full, checkpoint: true } });
  expect(saved.ok()).toBeTruthy();
  return boardId;
}

/** The screen box of one shape on the canvas, found by its accessible name (its text, or its kind when empty). */
export async function shapeBox(page: Page, name: string | RegExp): Promise<{ x: number; y: number; width: number; height: number }> {
  const shape = page.getByRole("region", { name: "Canvas" }).getByLabel(name, { exact: typeof name === "string" });
  await expect(shape).toHaveCount(1);
  const box = await shape.boundingBox();
  if (!box) throw new Error(`No box for the shape ${String(name)}`);
  return box;
}

/** The screen box of one shape on the canvas, found by its `data-shape-id` (the seeded ids are `seed-1`, `seed-2` and so on). */
export async function shapeBoxById(page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number }> {
  const shape = page.getByRole("region", { name: "Canvas" }).locator(`[data-shape-id="${id}"]`);
  await expect(shape).toHaveCount(1);
  const box = await shape.boundingBox();
  if (!box) throw new Error(`No box for the shape ${id}`);
  return box;
}

/**
 * Opens a slide from the Slides grid by its tile name (the first match in deck order).
 * With no grid (Freeform, an open slide, or a canvas that shows every slide) it does nothing.
 * It waits for the canvas first, so a call made while the board is still loading does not skip the grid.
 */
export async function openSlide(page: Page, name: string | RegExp): Promise<void> {
  await expect(page.getByRole("region", { name: "Canvas" })).toBeVisible();
  const grid = page.getByRole("listbox", { name: "Slides" });
  if ((await grid.count()) === 0) return;
  await grid.getByRole("option", { name }).first().dblclick();
  await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
}

/** A pointer drag in screen pixels. `modifiers` are held for the whole drag (for example "Shift"). */
export async function dragBy(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, opts: { steps?: number; modifiers?: string[] } = {}): Promise<void> {
  const keys = opts.modifiers ?? [];
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: opts.steps ?? 8 });
  await page.mouse.up();
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}
