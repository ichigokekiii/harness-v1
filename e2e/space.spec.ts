import { expect, test, type Locator, type Page, type Response } from "@playwright/test";
import type { Shape } from "../src/lib/domain";
import { audit, expectKnown, login, reset } from "./helpers";
import { formatKeys, shortcuts } from "../src/components/space/space-shortcuts";
import { dragBy, openSlide, seedBoard, shapeBox, shapeBoxById } from "./space-helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

/** The bottom-right cluster: Undo, Redo and the zoom buttons. The Discard toast has an Undo too, so tests reach the toolbar's through this. */
const history = (page: Page) => page.getByRole("region", { name: "Canvas" }).getByRole("group", { name: "History and zoom" });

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

test.describe("Selection", () => {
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
    // Layers lists topmost first, so the third rect is the first row.
    await page.getByRole("button", { name: "Layer rect" }).nth(0).click({ modifiers: ["Shift"] });
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("2 objects selected")).toBeVisible();
    await page.getByRole("button", { name: "Layer rect" }).nth(0).click({ modifiers: ["Shift"] });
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
    await history(page).getByRole("button", { name: "Undo" }).click();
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
    // The pane tabs appear in the same render that turns the phone gate on. Measure only after it.
    await expect(page.getByRole("button", { name: "canvas", exact: true })).toBeVisible();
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

test.describe("Shape model", () => {
  const model: Partial<Shape>[] = [
    { kind: "ellipse", x: 40, y: 40, w: 160, h: 100, fill: "#fdcc01" },
    { kind: "group", x: 300, y: 40, w: 200, h: 120 },
    { kind: "text", parentId: "seed-2", x: 0, y: 0, w: 100, h: 60, text: "Child A", fill: "transparent" },
    { kind: "text", parentId: "seed-2", x: 100, y: 60, w: 100, h: 60, text: "Child B", fill: "transparent" },
    { kind: "text", x: 40, y: 240, w: 160, h: 80, text: "Locked card", fill: "#eeeeee", locked: true },
    { x: 300, y: 240, w: 160, h: 80, text: "Hidden card", hidden: true },
    { x: 560, y: 240, w: 160, h: 80, text: "Free card" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = model) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return { boardId, canvas: page.getByRole("region", { name: "Canvas" }), inspector: page.getByRole("complementary", { name: "Inspector" }) };
  }

  test("an ellipse renders round", async ({ page }) => {
    const { canvas, inspector } = await open(page);
    const radius = await canvas.locator('[data-shape-id="seed-1"]').evaluate((node) => getComputedStyle(node).borderRadius);
    expect(radius).toContain("50%");
    // The first shape is selected on load, and an ellipse has a fill like a rectangle.
    await expect(inspector.getByText("Ellipse", { exact: true }).first()).toBeVisible();
    await expect(inspector.getByLabel("Fill")).toBeVisible();
  });

  test("a group renders its children and a click selects the group", async ({ page }) => {
    const { canvas, inspector } = await open(page);
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toBeVisible();
    await expect(canvas.locator('[data-shape-id="seed-4"]')).toBeVisible();
    await canvas.locator('[data-shape-id="seed-3"]').click();
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-shape-id="seed-3"]')).not.toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(inspector.getByText("Group", { exact: true }).first()).toBeVisible();
    await expect(inspector.getByText("Group size follows its contents.", { exact: true })).toBeVisible();
    await expect(inspector.getByLabel("X position")).toHaveValue("300");
    await expect(inspector.getByLabel("Y position")).toHaveValue("40");
    await expect(inspector.getByLabel("Rotation in degrees")).toBeEnabled();
    await expect(inspector.getByLabel("Width")).toHaveAttribute("readonly", "");
    await expect(inspector.getByLabel("Height")).toHaveAttribute("readonly", "");
    await expect(inspector.getByLabel("Width")).toHaveValue("200");
    await expect(inspector.getByRole("button", { name: "Unlock" })).toHaveCount(0);

    // The Layers panel nests the children, and a row can still select one.
    await page.getByRole("tab", { name: "Layers" }).click();
    const group = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Layer Group", exact: true }) });
    await expect(group.getByRole("button", { name: "Layer Child A" })).toBeVisible();
    await expect(group.getByRole("button", { name: "Layer Child B" })).toBeVisible();
    await group.getByRole("button", { name: "Layer Child B" }).click();
    await expect(canvas.locator('[data-shape-id="seed-4"]')).toHaveAttribute("data-selected", "true");
    await expect(inspector.getByLabel("X position")).toHaveValue("100");
    await expect(inspector.getByText("Group size follows its contents.")).toHaveCount(0);
  });

  test("a locked shape ignores a click", async ({ page }) => {
    const { canvas, inspector } = await open(page);
    await canvas.locator('[data-shape-id="seed-7"]').click();
    await expect(canvas.locator('[data-shape-id="seed-7"]')).toHaveAttribute("data-selected", "true");
    await canvas.locator('[data-shape-id="seed-5"]').click();
    await expect(canvas.locator('[data-shape-id="seed-7"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-shape-id="seed-5"]')).not.toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await canvas.locator('[data-shape-id="seed-5"]').click({ modifiers: ["Shift"] });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);

    // A drag on it moves nothing.
    const before = await shapeBoxById(page, "seed-5");
    await dragBy(page, { x: before.x + before.width / 2, y: before.y + before.height / 2 }, { x: before.x + before.width / 2 + 80, y: before.y + before.height / 2 + 40 });
    expect(await shapeBoxById(page, "seed-5")).toEqual(before);
    await expect(canvas.locator('[data-shape-id="seed-7"]')).toHaveAttribute("data-selected", "true");

    // Layers still reaches it. Its fields are off, the keys leave it alone, and Unlock frees it.
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer Locked card" }).click();
    await expect(canvas.locator('[data-shape-id="seed-5"]')).toHaveAttribute("data-selected", "true");
    for (const label of ["X position", "Y position", "Width", "Height", "Rotation in degrees", "Text"]) await expect(inspector.getByLabel(label)).toBeDisabled();
    await page.keyboard.press("Delete");
    await page.keyboard.press("ArrowRight");
    await expect(canvas.locator('[data-shape-id="seed-5"]')).toHaveCount(1);
    await expect(inspector.getByLabel("X position")).toHaveValue("40");

    await inspector.getByRole("button", { name: "Unlock" }).click();
    await expect(inspector.getByRole("button", { name: "Unlock" })).toHaveCount(0);
    await expect(inspector.getByLabel("X position")).toBeEnabled();
    await canvas.locator('[data-shape-id="seed-7"]').click();
    await canvas.locator('[data-shape-id="seed-5"]').click();
    await expect(canvas.locator('[data-shape-id="seed-5"]')).toHaveAttribute("data-selected", "true");
  });

  test("a locked group ignores a click on its children", async ({ page }) => {
    const { canvas } = await open(page, [
      { kind: "group", x: 40, y: 40, w: 200, h: 120, locked: true },
      { kind: "text", parentId: "seed-1", x: 0, y: 0, w: 200, h: 120, text: "Inside", fill: "transparent" },
      { x: 400, y: 40, w: 160, h: 80, text: "Free card" },
    ]);
    await canvas.locator('[data-shape-id="seed-3"]').click();
    await canvas.locator('[data-shape-id="seed-2"]').click();
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
  });

  test("a hidden shape is not drawn and not exported", async ({ page }) => {
    const { canvas } = await open(page);
    await expect(canvas.locator('[data-shape-id="seed-7"]')).toBeVisible();
    await expect(canvas.locator('[data-shape-id="seed-6"]')).toHaveCount(0);
    await expect(canvas.getByText("Hidden card")).toHaveCount(0);

    const slides = await seedBoard(
      page,
      [
        { kind: "frame", x: 40, y: 40, w: 300, h: 200, text: "Visible slide" },
        { kind: "frame", x: 400, y: 40, w: 300, h: 200, text: "Hidden slide", hidden: true },
        { kind: "frame", parentId: "seed-1", x: 20, y: 120, w: 100, h: 60, text: "Nested slide" },
      ],
      { title: "Print board" },
    );
    await page.goto(`/space/${slides}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    await expect(canvas.locator('[data-shape-id="seed-2"], [data-shape-id="seed-2-text"]')).toHaveCount(0);
    await expect(canvas.getByLabel("Hidden slide")).toHaveCount(0);
    await expect(canvas.getByText("Hidden slide")).toHaveCount(0);
    // The print deck holds the top-level frames that are shown: no hidden one, no nested one.
    const deck = page.locator(".print-root article");
    await expect(deck).toHaveCount(1);
    await expect(deck.first()).toContainText("Visible slide");
    await expect(page.locator(".print-root")).not.toContainText("Hidden slide");
    await expect(page.locator(".print-root")).not.toContainText("Nested slide");
  });

  test("after a reorder the print articles follow the new order", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "frame", x: 40, y: 40, w: 640, h: 360, text: "First printed", slide: true },
        { kind: "frame", x: 740, y: 40, w: 640, h: 360, text: "Left out", hidden: true },
        { kind: "frame", x: 1440, y: 40, w: 640, h: 360, text: "Second printed", slide: true },
      ],
      { mode: "slides", title: "Print order" },
    );
    await page.goto(`/space/${boardId}`);
    const articles = page.locator(".print-root article");
    await expect(articles).toHaveText(["First printed", "Second printed"]);
    await page.getByRole("listbox", { name: "Slides" }).getByRole("option", { name: /Second printed/ }).click();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(articles).toHaveText(["Second printed", "First printed"]);
  });

  test("the server refuses an unknown shape kind and accepts ellipse and group", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{ x: 10, y: 10 }]);
    const put = (shapes: unknown) => page.request.put(`/api/harness/boards/${boardId}`, { data: { shapes } });
    const base = { id: "s", kind: "rect", x: 0, y: 0, w: 10, h: 10, text: "", fill: "#fff", color: "#000", fontSize: 16, fontWeight: 400, align: "left", opacity: 1, radius: 0, stroke: "#000", slide: false };
    expect((await put([{ ...base, kind: "blob" }])).status()).toBe(400);
    expect((await put([{ ...base, x: "far" }])).status()).toBe(400);
    expect((await put([{ ...base, id: undefined }])).status()).toBe(400);
    expect((await put([{ ...base, locked: "yes" }])).status()).toBe(400);
    expect((await put("not a list")).status()).toBe(400);
    expect((await put(Array.from({ length: 2001 }, (_, index) => ({ ...base, id: `s${index}` })))).status()).toBe(400);
    expect((await put([{ ...base, kind: "draw", points: Array.from({ length: 5001 }, () => ({ x: 0, y: 0 })) }])).status()).toBe(400);
    // A refused write leaves the board as it was.
    expect(((await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: { shapes: unknown[] } }).board.shapes).toHaveLength(1);

    const ok = await put([
      { ...base, id: "e", kind: "ellipse", locked: true, hidden: false, rotation: 12.5, extra: "kept" },
      { ...base, id: "g", kind: "group" },
      { ...base, id: "d", kind: "draw", points: Array.from({ length: 5000 }, () => ({ x: 1, y: 2 })) },
    ]);
    expect(ok.status()).toBe(200);
    const read = (await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: { shapes: { id: string; kind: string; extra?: string }[] } };
    expect(read.board.shapes.map((shape) => shape.kind)).toEqual(["ellipse", "group", "draw"]);
    expect(read.board.shapes[0].extra).toBe("kept");
  });
});

type BoardRead = { board: { title: string; mode: string; shapes: Shape[]; log: unknown[]; saved?: { title: string; mode: string; shapes: Shape[]; log: unknown[] } } };
type PutBody = { checkpoint?: boolean; title?: string; mode?: string; shapes: Shape[] };

const isBoardPut = (response: Response) => response.request().method() === "PUT" && /\/api\/harness\/boards\/[^/]+$/.test(response.url());

/** Every PUT the page itself sends to a board. The seeding helper uses the API context, so it is not counted. */
function watchPuts(page: Page): PutBody[] {
  const puts: PutBody[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && /\/api\/harness\/boards\/[^/]+$/.test(request.url())) puts.push(request.postDataJSON() as PutBody);
  });
  return puts;
}

/** One macrotask on a channel the fake clock does not touch, so React has committed and run its effects. */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(0);
      }),
  );
}

async function readBoard(page: Page, id: string) {
  const response = await page.request.get(`/api/harness/boards/${id}`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as BoardRead).board;
}

/** Fake clock installed before the first load, then stopped, so only `runFor` moves time (P3-R10). */
async function openTimed(page: Page, shapes: Partial<Shape>[] = cards.slice(0, 3)) {
  await page.clock.install();
  await login(page, "faculty");
  const boardId = await seedBoard(page, shapes);
  const puts = watchPuts(page);
  await page.goto(`/space/${boardId}`);
  await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("80");
  await settle(page);
  await page.clock.pauseAt(new Date(Date.now() + 5_000));
  return { boardId, puts, inspector: page.getByRole("complementary", { name: "Inspector" }) };
}

async function setX(page: Page, value: number) {
  await page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position").fill(String(value));
  await settle(page);
}

const status = (page: Page) => page.getByRole("status").filter({ hasText: /^(Saved|Saving|Not saved)$/ });
const badge = (page: Page) => page.getByText("Edits since last save", { exact: true });
const headerSave = (page: Page) => page.getByRole("button", { name: "Save", exact: true });

test.describe("Autosave, Save and Discard", () => {
  test("opening a board sends no request", async ({ page }) => {
    // The seed board is stored unsplit and the page works on the split form. That is not an edit.
    await page.clock.install();
    await login(page, "faculty");
    const puts = watchPuts(page);
    await page.goto("/space/board-ecosystems");
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toBeVisible();
    await settle(page);
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    await page.clock.runFor(5000);
    expect(puts).toEqual([]);
    await expect(badge(page)).toHaveCount(0);
    await expect(headerSave(page)).toBeDisabled();
  });

  test("an edit autosaves once, 1000 ms after the last change", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    await setX(page, 100);
    await page.clock.runFor(200);
    await setX(page, 120);
    await page.clock.runFor(200);
    await setX(page, 140);
    await page.clock.runFor(999);
    expect(puts).toHaveLength(0);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1);
    await sent;
    expect(puts).toHaveLength(1);
    expect(puts[0]?.checkpoint).toBeUndefined();
    expect(puts[0]?.shapes[0]?.x).toBe(140);
    await expect(status(page)).toHaveText("Saved");
    await expect(badge(page)).toBeVisible();
    await page.clock.runFor(5000);
    expect(puts).toHaveLength(1);
    const read = await readBoard(page, boardId);
    expect(read.shapes[0]?.x).toBe(140);
    expect(read.saved?.shapes[0]?.x).toBe(80);
  });

  test("Save records the saved version", async ({ page }) => {
    const { boardId, puts, inspector } = await openTimed(page);
    await setX(page, 140);
    await expect(headerSave(page)).toBeEnabled();
    await expect(inspector.getByRole("button", { name: "Save edits" })).toBeEnabled();
    await expect(inspector.getByRole("button", { name: "Discard" })).toBeEnabled();
    const sent = page.waitForResponse(isBoardPut);
    await headerSave(page).click();
    await sent;
    expect(puts).toHaveLength(1);
    expect(puts[0]?.checkpoint).toBe(true);
    await expect(page.getByText("Board saved", { exact: true })).toBeVisible();
    await expect(badge(page)).toHaveCount(0);
    await expect(headerSave(page)).toBeDisabled();
    await expect(inspector.getByRole("button", { name: "Save edits" })).toBeDisabled();
    await expect(inspector.getByRole("button", { name: "Discard" })).toBeDisabled();
    // The autosave timer of that edit has nothing left to send.
    await page.clock.runFor(5000);
    expect(puts).toHaveLength(1);
    const read = await readBoard(page, boardId);
    expect(read.saved).toEqual({ title: read.title, mode: read.mode, shapes: read.shapes, log: read.log });
    expect(read.saved?.shapes[0]?.x).toBe(140);
  });

  test("Save edits in the inspector saves too, and a failed save says so", async ({ page }) => {
    const { puts, inspector } = await openTimed(page);
    await setX(page, 150);
    await page.route(/\/api\/harness\/boards\/[^/]+$/, (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, json: { error: "Nope." } }) : route.continue()));
    const failed = page.waitForResponse(isBoardPut);
    await inspector.getByRole("button", { name: "Save edits" }).click();
    await failed;
    await expect(page.getByText("Could not save the board. Try again.", { exact: true })).toBeVisible();
    // Unsynced after a failure: the spoken status must not say Saved.
    await expect(status(page)).toHaveText("Not saved");
    await expect(badge(page)).toBeVisible();
    await expect(headerSave(page)).toBeEnabled();
    await page.unroute(/\/api\/harness\/boards\/[^/]+$/);
    const sent = page.waitForResponse(isBoardPut);
    await inspector.getByRole("button", { name: "Save edits" }).click();
    await sent;
    expect(puts.map((put) => put.checkpoint)).toEqual([true, true]);
    await expect(badge(page)).toHaveCount(0);
    await expect(status(page)).toHaveText("Saved");
  });

  test("Discard returns to the saved version and Undo brings the edits back", async ({ page }) => {
    const { boardId, inspector } = await openTimed(page);
    const x = inspector.getByLabel("X position");
    await setX(page, 200);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(200);
    await expect(badge(page)).toBeVisible();

    await inspector.getByRole("button", { name: "Discard" }).click();
    await expect(x).toHaveValue("80");
    await expect(page.getByText("Edits discarded", { exact: true })).toBeVisible();
    await expect(badge(page)).toHaveCount(0);
    await expect(inspector.getByRole("button", { name: "Discard" })).toBeDisabled();

    await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
    await expect(x).toHaveValue("200");
    await expect(badge(page)).toBeVisible();
  });

  test("a reload after Discard keeps the saved content", async ({ page }) => {
    const { boardId, inspector } = await openTimed(page);
    await setX(page, 200);
    let sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    await inspector.getByRole("button", { name: "Discard" }).click();
    await expect(inspector.getByLabel("X position")).toHaveValue("80");
    sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(80);
    await page.clock.resume();
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("80");
    await expect(badge(page)).toHaveCount(0);
  });

  test("undo covers fill, opacity, font size, weight, align, text color, text, title and mode", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [
      { kind: "text", x: 80, y: 80, w: 200, h: 60, text: "Hello", fill: "transparent" },
      { kind: "rect", x: 360, y: 80, w: 160, h: 100, text: "" },
    ]);
    await page.goto(`/space/${boardId}`);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByLabel("X position")).toHaveValue("80");
    const undo = async () => {
      await history(page).getByRole("button", { name: "Undo" }).click();
      await settle(page);
    };

    await inspector.getByLabel("Size").fill("30");
    await expect(inspector.getByLabel("Size")).toHaveValue("30");
    await undo();
    await expect(inspector.getByLabel("Size")).toHaveValue("16");

    await inspector.getByLabel("Weight").selectOption("700");
    await undo();
    await expect(inspector.getByLabel("Weight")).toHaveValue("400");

    await inspector.getByLabel("Align").selectOption("center");
    await undo();
    await expect(inspector.getByLabel("Align")).toHaveValue("left");

    const color = inspector.locator('input[type="color"][aria-label="Color"]');
    await color.fill("#ff0000");
    await expect(color).toHaveValue("#ff0000");
    await undo();
    await expect(color).toHaveValue("#1a1a18");

    const opacity = inspector.locator('input[type="range"]');
    await opacity.fill("0.5");
    await expect(opacity).toHaveValue("0.5");
    await undo();
    await expect(opacity).toHaveValue("1");

    const text = inspector.getByRole("textbox", { name: "Text", exact: true });
    await text.fill("Changed words");
    await expect(page.getByRole("region", { name: "Canvas" }).locator('[data-shape-id="seed-1"]')).toContainText("Changed words");
    await undo();
    await expect(text).toHaveValue("Hello");

    await page.getByRole("region", { name: "Canvas" }).locator('[data-shape-id="seed-2"]').click();
    const fill = inspector.locator('input[type="color"][aria-label="Fill"]');
    await fill.fill("#00aa00");
    await expect(fill).toHaveValue("#00aa00");
    await undo();
    await expect(fill).toHaveValue("#ffffff");

    const title = page.getByRole("textbox", { name: "Board title" });
    await title.fill("Renamed");
    await undo();
    await expect(title).toHaveValue("Test board");

    await page.getByRole("button", { name: "slides" }).click();
    await expect(page.getByRole("button", { name: "slides" })).toHaveAttribute("aria-pressed", "true");
    await undo();
    await expect(page.getByRole("button", { name: "freeform" })).toHaveAttribute("aria-pressed", "true");
  });

  test("a window focus does not replace unsynced edits", async ({ page }) => {
    const { boardId, inspector } = await openTimed(page);
    await setX(page, 200);
    const reads: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "GET" && request.url().endsWith(`/api/harness/boards/${boardId}`)) reads.push(request.url());
    });
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
    });
    await page.clock.runFor(100);
    await settle(page);
    expect(reads).toEqual([]);
    await expect(inspector.getByLabel("X position")).toHaveValue("200");
    await expect(badge(page)).toBeVisible();
  });

  test("leaving the board flushes a pending autosave", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { boardId, puts } = await openTimed(page);
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    await setX(page, 222);
    expect(puts).toHaveLength(0);
    await page.getByRole("navigation", { name: "Chat or Space" }).getByRole("link", { name: "Chat" }).click();
    await expect(page).toHaveURL(/\/chat/);
    await expect.poll(async () => (await readBoard(page, boardId)).shapes[0]?.x).toBe(222);
    expect(dialogs).toEqual([]);
  });

  test("a reload with a pending autosave warns, and a synced board does not", async ({ page }) => {
    const { puts, inspector } = await openTimed(page);
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.accept();
    });
    // A click first: Chromium only shows the prompt after a user gesture.
    await inspector.getByRole("heading", { name: "Inspector" }).click();
    await setX(page, 150);
    expect(puts).toHaveLength(0);
    await page.clock.resume();
    await page.reload();
    expect(dialogs).toEqual(["beforeunload"]);

    // The person went on with the reload, and the page sent the pending edit as it left (pagehide), so it is not lost.
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(inspector.getByLabel("X position")).toHaveValue("150");
    await settle(page);
    await page.clock.pauseAt(new Date(Date.now() + 5_000));
    await inspector.getByRole("heading", { name: "Inspector" }).click();
    await setX(page, 160);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    await expect(status(page)).toHaveText("Saved");
    await page.clock.resume();
    await page.reload();
    await expect(inspector.getByLabel("X position")).toHaveValue("160");
    expect(dialogs).toEqual(["beforeunload"]);
  });

  test("the server seeds saved on the first plain PUT and sets it on a checkpoint", async ({ page }) => {
    await login(page, "faculty");
    const first = await readBoard(page, "board-ecosystems");
    expect(first.saved).toBeUndefined();
    const put = (data: object) => page.request.put("/api/harness/boards/board-ecosystems", { data });

    expect((await put({ title: "Plain edit" })).ok()).toBeTruthy();
    const afterPlain = await readBoard(page, "board-ecosystems");
    expect(afterPlain.title).toBe("Plain edit");
    expect(afterPlain.saved).toEqual({ title: first.title, mode: first.mode, shapes: first.shapes, log: first.log });

    expect((await put({ title: "Plain edit two" })).ok()).toBeTruthy();
    expect((await readBoard(page, "board-ecosystems")).saved?.title).toBe(first.title);

    expect((await put({ title: "Checkpoint", mode: "freeform", checkpoint: true })).ok()).toBeTruthy();
    const afterCheckpoint = await readBoard(page, "board-ecosystems");
    expect(afterCheckpoint.saved).toEqual({ title: "Checkpoint", mode: "freeform", shapes: first.shapes, log: first.log });

    const made = await page.request.post("/api/harness/boards", { data: { title: "Fresh", prompt: "A short lesson." } });
    const { boardId } = (await made.json()) as { boardId: string };
    const fresh = await readBoard(page, boardId);
    expect(fresh.saved).toEqual({ title: fresh.title, mode: fresh.mode, shapes: fresh.shapes, log: fresh.log });
  });

  test("a rename refreshes the sidebar boards list", async ({ page }) => {
    const { puts } = await openTimed(page);
    await page.getByRole("textbox", { name: "Board title" }).fill("Renamed board");
    await settle(page);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect(puts).toHaveLength(1);
    await page.clock.resume();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.getByRole("link", { name: "Renamed board" })).toBeVisible();
  });

  test("switching boards in the sidebar flushes the pending edit of the board you leave", async ({ page }) => {
    await page.clock.install();
    await login(page, "faculty");
    const alpha = await seedBoard(page, cards.slice(0, 3), { title: "Board Alpha" });
    const bravo = await seedBoard(page, cards.slice(0, 3), { title: "Board Bravo" });
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    // Bravo is visited first, so it is cached when we come back to it: its load() runs before Alpha's flush request starts.
    await page.goto(`/space/${bravo}`);
    const title = page.getByRole("textbox", { name: "Board title" });
    await expect(title).toHaveValue("Board Bravo");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("80");
    await settle(page);
    await page.clock.pauseAt(new Date(Date.now() + 5_000));

    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.getByRole("link", { name: "Board Alpha" }).click();
    await expect(page).toHaveURL(new RegExp(`/space/${alpha}$`));
    // The clock is stopped, so Alpha's query delivers its result only when time moves a little.
    await expect(async () => {
      await page.clock.runFor(50);
      await expect(title).toHaveValue("Board Alpha", { timeout: 500 });
    }).toPass();
    await setX(page, 222);

    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.getByRole("link", { name: "Board Bravo" }).click();
    await expect(page).toHaveURL(new RegExp(`/space/${bravo}$`));
    await expect(title).toHaveValue("Board Bravo");
    await expect.poll(async () => (await readBoard(page, alpha)).shapes[0]?.x).toBe(222);
    expect((await readBoard(page, bravo)).shapes[0]?.x).toBe(80);
    expect(dialogs).toEqual([]);
  });

  test("autosave waits while a drag is held and starts over when it is released", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    const box = await shapeBoxById(page, "seed-1");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 4 });
    await settle(page);
    await page.clock.runFor(2000);
    expect(puts).toHaveLength(0);
    await page.mouse.move(at.x + 60, at.y, { steps: 2 });
    await settle(page);
    await page.clock.runFor(2000);
    expect(puts).toHaveLength(0);

    await page.mouse.up();
    await settle(page);
    await page.clock.runFor(999);
    expect(puts).toHaveLength(0);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1);
    await sent;
    expect(puts).toHaveLength(1);
    expect(puts[0]?.checkpoint).toBeUndefined();
    expect(puts[0]?.shapes[0]?.x).toBeGreaterThan(80);
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(puts[0]?.shapes[0]?.x);
  });
});

test.describe("Review fixes", () => {
  test("a blank board title is never sent, and leaving the field puts the last title back", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    const title = page.getByRole("textbox", { name: "Board title" });
    await title.fill("");
    await settle(page);
    await page.clock.runFor(2000);
    await settle(page);
    expect(puts).toHaveLength(0);
    await title.blur();
    await expect(title).toHaveValue("Test board");
    await title.fill("Renamed");
    await settle(page);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect((await readBoard(page, boardId)).title).toBe("Renamed");
    // The server says no to a blank title instead of silently dropping it.
    const blank = await page.request.put(`/api/harness/boards/${boardId}`, { data: { title: "" } });
    expect(blank.status()).toBe(400);
    expect((await page.request.put(`/api/harness/boards/${boardId}`, { data: { title: "   " } })).status()).toBe(400);
    expect((await readBoard(page, boardId)).title).toBe("Renamed");
  });

  test("a save that throws after the request still lets the next edit save", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    // 200 with a body the client cannot read, so the failure happens after the request returned.
    await page.route(/\/api\/harness\/boards\/[^/]+$/, (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 200, contentType: "application/json", body: "null" }) : route.continue()));
    await setX(page, 150);
    const failed = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await failed;
    await expect(page.getByText("Could not save the board. Try again.", { exact: true })).toBeVisible();
    await expect(status(page)).toHaveText("Not saved");
    await page.unroute(/\/api\/harness\/boards\/[^/]+$/);
    await setX(page, 160);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    await expect(status(page)).toHaveText("Saved");
    expect(puts).toHaveLength(2);
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(160);
  });

  test("the toast Undo after Discard does nothing once a newer edit exists", async ({ page }) => {
    const { boardId, inspector } = await openTimed(page);
    const x = inspector.getByLabel("X position");
    await setX(page, 200);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    await inspector.getByRole("button", { name: "Discard" }).click();
    await expect(x).toHaveValue("80");
    await setX(page, 300);
    await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
    await settle(page);
    await expect(x).toHaveValue("300");
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(200);
  });

  test("a drag whose release is lost ends on window blur, and autosave resumes", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    const box = await shapeBoxById(page, "seed-1");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 4 });
    await settle(page);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await settle(page);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect(puts).toHaveLength(1);
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBeGreaterThan(80);
    await page.mouse.up();
  });

  test("a move with no button held ends the gesture", async ({ page }) => {
    const { puts } = await openTimed(page);
    const box = await shapeBoxById(page, "seed-1");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 4 });
    await settle(page);
    await page.evaluate(([x, y]) => window.dispatchEvent(new PointerEvent("pointermove", { buttons: 0, clientX: x, clientY: y })), [at.x + 80, at.y]);
    await settle(page);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1000);
    await sent;
    expect(puts).toHaveLength(1);
    await page.mouse.up();
  });

  test("a drag that outlives its board changes nothing on the next one", async ({ page }) => {
    await login(page, "faculty");
    const alpha = await seedBoard(page, cards.slice(0, 3), { title: "Board Alpha" });
    await seedBoard(page, cards.slice(0, 3), { title: "Board Bravo" });
    await page.goto(`/space/${alpha}`);
    const title = page.getByRole("textbox", { name: "Board title" });
    await expect(title).toHaveValue("Board Alpha");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    const link = page.getByRole("link", { name: "Board Bravo" });
    await expect(link).toBeVisible();
    const box = await shapeBoxById(page, "seed-1");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y, { steps: 4 });
    // A click event, so the pointer stays down on the old board while the router moves on.
    await link.evaluate((element) => (element as HTMLElement).click());
    await expect(title).toHaveValue("Board Bravo");
    await page.mouse.up();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(title).toHaveValue("Board Bravo");
    // Bravo's content is untouched: no step from the other board was recorded on it.
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("80");
  });

  test("coming back to a seeded board after a leave-flush keeps its saved version, so Discard works", async ({ page }) => {
    await page.clock.install();
    await login(page, "faculty");
    const other = await seedBoard(page, cards.slice(0, 3), { title: "Board Other" });
    await page.goto("/space/board-ecosystems");
    await openSlide(page, /Show, don't tell/);
    const title = page.getByRole("textbox", { name: "Board title" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    // The slide's place is not editable in Slides, so the edit is to its text.
    const x = inspector.getByLabel("Text", { exact: true });
    await expect(x).toBeVisible();
    const original = await x.inputValue();
    await settle(page);
    await page.clock.pauseAt(new Date(Date.now() + 5_000));
    await x.fill("Edited headline");
    await settle(page);
    // The flush answers only after the store holds the other board, so the cache cannot borrow `saved` from the store.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/harness\/boards\/board-ecosystems$/, async (route) => {
      if (route.request().method() === "PUT") await gate;
      await route.continue();
    });
    const flushed = page.waitForResponse(isBoardPut);
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.getByRole("link", { name: "Board Other" }).click();
    await expect(page).toHaveURL(new RegExp(`/space/${other}$`));
    await expect(async () => {
      await page.clock.runFor(50);
      await expect(title).toHaveValue("Board Other", { timeout: 500 });
    }).toPass();
    release();
    await flushed;
    await settle(page);
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.getByRole("link", { name: "Show, don't tell" }).click();
    await expect(page).toHaveURL(/\/space\/board-ecosystems$/);
    await expect(async () => {
      await page.clock.runFor(50);
      await expect(x).toHaveValue("Edited headline", { timeout: 500 });
    }).toPass();
    await expect(badge(page)).toBeVisible();
    await inspector.getByRole("button", { name: "Discard" }).click();
    await expect(x).toHaveValue(original);
  });

  test("the server checks text, parentId, fill and the log", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{ x: 10, y: 10 }]);
    const put = (data: unknown) => page.request.put(`/api/harness/boards/${boardId}`, { data });
    const base = { id: "s", kind: "rect", x: 0, y: 0, w: 10, h: 10, text: "", fill: "#fff", color: "#000", fontSize: 16, fontWeight: 400, align: "left", opacity: 1, radius: 0, stroke: "#000", slide: false };
    expect((await put({ shapes: [{ ...base, text: 5 }] })).status()).toBe(400);
    expect((await put({ shapes: [{ ...base, fill: 5 }] })).status()).toBe(400);
    expect((await put({ shapes: [{ ...base, parentId: 5 }] })).status()).toBe(400);
    expect((await put({ log: "nope" })).status()).toBe(400);
    expect((await put({ log: [{ id: "l", kind: "other" }] })).status()).toBe(400);
    expect((await put({ log: [{ id: "l", kind: "user", text: 5, at: "now" }] })).status()).toBe(400);
    expect((await put({ log: [{ id: "l", kind: "step", label: "Draft" }] })).status()).toBe(400);
    expect((await put({ log: Array.from({ length: 5001 }, (_, index) => ({ id: `l${index}`, kind: "note", text: "x" })) })).status()).toBe(400);
    expect((await put({ shapes: [{ ...base, parentId: "p", text: "hi" }] })).status()).toBe(200);
    expect(
      (
        await put({
          log: [
            { id: "l1", kind: "user", text: "Make slides", at: "2026-01-01T00:00:00.000Z" },
            { id: "l2", kind: "step", label: "Draft", state: "done" },
            { id: "l3", kind: "note", text: "Check it" },
          ],
        })
      ).status(),
    ).toBe(200);
  });
});

test.describe("Camera", () => {
  // Spread far enough that the board does not fit at its first zoom, so a fit has to change it.
  const spread: Partial<Shape>[] = [
    { x: 0, y: 0, w: 300, h: 200, text: "Top left" },
    { x: 3000, y: 100, w: 300, h: 200, text: "Far right" },
    { x: 1500, y: 1800, w: 300, h: 200, text: "Far below" },
  ];

  async function open(page: Page) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, spread);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const zoomLabel = (canvas: ReturnType<Page["getByRole"]>) => canvas.getByRole("button", { name: /^Reset zoom from/ });
  const percent = async (canvas: ReturnType<Page["getByRole"]>) => Number.parseInt((await zoomLabel(canvas).innerText()).replace("%", ""), 10);

  test("Shift+1 fits every object", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("Shift+1");
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    for (const id of ["seed-1", "seed-2", "seed-3"]) {
      const box = await shapeBoxById(page, id);
      expect(box.x).toBeGreaterThanOrEqual(stage.x);
      expect(box.y).toBeGreaterThanOrEqual(stage.y);
      expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width);
      expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
    }
    // The bounds are 3300 by 2000 and the stage is far smaller, so the fit zoomed out.
    expect(await percent(canvas)).toBeLessThan(40);
  });

  test("Shift+2 fits the selection", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("Shift+1");
    const wide = await shapeBoxById(page, "seed-2");
    await canvas.locator('[data-shape-id="seed-2"]').click();
    await page.keyboard.press("Shift+2");
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    const box = await shapeBoxById(page, "seed-2");
    expect(box.width).toBeGreaterThan(wide.width * 2);
    expect(box.x).toBeGreaterThanOrEqual(stage.x);
    expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(Math.abs(box.x + box.width / 2 - (stage.x + stage.width / 2))).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - (stage.y + stage.height / 2))).toBeLessThan(2);
    // With nothing selected it does nothing.
    await page.keyboard.press("Escape");
    const label = await zoomLabel(canvas).innerText();
    await page.keyboard.press("Shift+2");
    await expect(zoomLabel(canvas)).toHaveText(label);
  });

  test("Cmd+0 sets 100%", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("Shift+1");
    await expect(zoomLabel(canvas)).not.toHaveText("100%");
    await page.keyboard.press("ControlOrMeta+0");
    await expect(zoomLabel(canvas)).toHaveText("100%");
  });

  test("Cmd plus and Cmd minus zoom and the browser default is prevented", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("ControlOrMeta+0");
    await page.keyboard.press("ControlOrMeta+=");
    await expect(zoomLabel(canvas)).toHaveText("125%");
    await page.keyboard.press("ControlOrMeta+Shift+=");
    await expect(zoomLabel(canvas)).toHaveText("156%");
    await page.keyboard.press("ControlOrMeta+-");
    await expect(zoomLabel(canvas)).toHaveText("125%");
    const prevented = await page.evaluate(() => {
      const send = (init: KeyboardEventInit) => !document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true, ...init }));
      return [send({ key: "=", code: "Equal" }), send({ key: "+", code: "Equal", shiftKey: true }), send({ key: "-", code: "Minus" }), send({ key: "0", code: "Digit0" })];
    });
    expect(prevented).toEqual([true, true, true, true]);
    // The browser default is the page zoom: the page itself did not scale.
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
  });

  test("zoom stops at 5% and 400%", async ({ page }) => {
    const canvas = await open(page);
    for (let step = 0; step < 30; step += 1) await page.keyboard.press("ControlOrMeta+-");
    await expect(zoomLabel(canvas)).toHaveText("5%");
    for (let step = 0; step < 40; step += 1) await page.keyboard.press("ControlOrMeta+=");
    await expect(zoomLabel(canvas)).toHaveText("400%");
  });

  test("the keys do nothing while typing in a field", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("ControlOrMeta+0");
    await page.getByRole("textbox", { name: "Board title" }).focus();
    await page.keyboard.press("ControlOrMeta+=");
    await page.keyboard.press("Shift+1");
    await expect(zoomLabel(canvas)).toHaveText("100%");
  });

  test("the zoom buttons use the same camera", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("ControlOrMeta+0");
    await canvas.getByRole("button", { name: "Zoom in" }).click();
    await expect(zoomLabel(canvas)).toHaveText("125%");
    await canvas.getByRole("button", { name: "Zoom out" }).click();
    await canvas.getByRole("button", { name: "Zoom out" }).click();
    await expect(zoomLabel(canvas)).toHaveText("80%");
    await zoomLabel(canvas).click();
    await expect(zoomLabel(canvas)).toHaveText("100%");
  });
});

test.describe("Pointer and tools", () => {
  // Three cards close together and one far away, so a marquee can take exactly three.
  const group: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 260, y: 80, w: 120, h: 80, text: "Card B" },
    { x: 80, y: 200, w: 120, h: 80, text: "Card C" },
    { x: 560, y: 360, w: 120, h: 80, text: "Card D" },
  ];
  type Box = { x: number; y: number; width: number; height: number };
  const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

  async function open(page: Page, shapes: Partial<Shape>[] = group, opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const selected = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator('[data-selected="true"]');
  const pill = (page: Page, name: string) => page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name, exact: true });
  /** Corners of a marquee that reaches Cards A, B and C and stays clear of D, in screen pixels. */
  async function marqueeAround(page: Page) {
    const a = await shapeBoxById(page, "seed-1");
    const b = await shapeBoxById(page, "seed-2");
    const c = await shapeBoxById(page, "seed-3");
    return { from: { x: a.x - 20, y: a.y - 20 }, to: { x: b.x + b.width + 20, y: c.y + c.height + 20 } };
  }

  test("V F R T P C pick tools and do nothing while typing", async ({ page }) => {
    const canvas = await open(page);
    const tools: [string, string][] = [
      ["f", "Frame"],
      ["r", "Rectangle"],
      ["t", "Text"],
      ["p", "Draw"],
      ["c", "Comment"],
      ["v", "Move"],
    ];
    await expect(canvas).toHaveAttribute("data-tool", "select");
    for (const [key, name] of tools) {
      await page.keyboard.press(key);
      await expect(pill(page, name)).toHaveAttribute("aria-pressed", "true");
    }
    // O is the Shape button showing Ellipse. H has no pill button: nothing in the pill is pressed, and the canvas says which tool is on.
    await page.keyboard.press("o");
    await expect(canvas).toHaveAttribute("data-tool", "ellipse");
    await expect(pill(page, "Ellipse")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("h");
    await expect(canvas).toHaveAttribute("data-tool", "hand");
    await expect(page.getByRole("toolbar", { name: "Canvas tools" }).locator('[aria-pressed="true"]')).toHaveCount(0);
    await page.keyboard.press("V");
    await expect(canvas).toHaveAttribute("data-tool", "select");
    // A capital letter is Shift held: not a tool key. Neither is a letter with a modifier.
    await page.keyboard.press("Shift+R");
    await page.keyboard.press("Alt+f");
    await expect(canvas).toHaveAttribute("data-tool", "select");
    // Typing leaves the tool alone.
    const title = page.getByRole("textbox", { name: "Board title" });
    await title.focus();
    await page.keyboard.type("rfthoc");
    await expect(title).toHaveValue(/rfthoc$/);
    await expect(canvas).toHaveAttribute("data-tool", "select");
    await expect(pill(page, "Move")).toHaveAttribute("aria-pressed", "true");
  });

  test("dragging on empty canvas draws a marquee that selects three shapes", async ({ page }) => {
    const canvas = await open(page);
    const { from, to } = await marqueeAround(page);
    const before = [await shapeBoxById(page, "seed-1"), await shapeBoxById(page, "seed-2")];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    // While the button is down the rectangle shows, hidden from assistive tech, and the selection already follows it.
    const rect = canvas.locator("[data-marquee]");
    await expect(rect).toHaveCount(1);
    await expect(rect).toHaveAttribute("aria-hidden", "true");
    await expect(selected(canvas)).toHaveCount(3);
    await page.mouse.up();
    await expect(canvas.locator("[data-marquee]")).toHaveCount(0);
    await expect(selected(canvas)).toHaveCount(3);
    for (const id of ["seed-1", "seed-2", "seed-3"]) await expect(canvas.locator(`[data-shape-id="${id}"]`)).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-shape-id="seed-4"]')).not.toHaveAttribute("data-selected", "true");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("3 objects selected")).toBeVisible();
    // A marquee is not an edit: nothing moved, and there is no history step to undo.
    expect(await shapeBoxById(page, "seed-1")).toEqual(before[0]);
    expect(await shapeBoxById(page, "seed-2")).toEqual(before[1]);
    await expect(history(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Z");
    expect(await shapeBoxById(page, "seed-1")).toEqual(before[0]);
  });

  test("Shift-marquee adds", async ({ page }) => {
    const canvas = await open(page);
    await canvas.locator('[data-shape-id="seed-4"]').click();
    await expect(selected(canvas)).toHaveCount(1);
    const { from, to } = await marqueeAround(page);
    await dragBy(page, from, to, { modifiers: ["Shift"] });
    await expect(selected(canvas)).toHaveCount(4);
    // Without Shift the marquee replaces the selection.
    await dragBy(page, from, to);
    await expect(selected(canvas)).toHaveCount(3);
    await expect(canvas.locator('[data-shape-id="seed-4"]')).not.toHaveAttribute("data-selected", "true");
  });

  test("a click on empty canvas clears the selection", async ({ page }) => {
    const canvas = await open(page);
    await expect(selected(canvas)).toHaveCount(1);
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + stage.width - 60, stage.y + 60);
    await expect(selected(canvas)).toHaveCount(0);
    // A Shift-click on empty canvas keeps what is selected.
    await canvas.locator('[data-shape-id="seed-2"]').click();
    await page.keyboard.down("Shift");
    await page.mouse.click(stage.x + stage.width - 60, stage.y + 60);
    await page.keyboard.up("Shift");
    await expect(selected(canvas)).toHaveCount(1);
  });

  test("Space-drag, middle-drag and the wheel pan, and a plain empty drag does not", async ({ page }) => {
    const canvas = await open(page);
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    const start = { x: stage.x + stage.width - 80, y: stage.y + 80 };
    const home = await shapeBoxById(page, "seed-1");

    // A plain drag on empty canvas is a marquee: nothing moves.
    await dragBy(page, start, { x: start.x - 40, y: start.y + 30 });
    expect(await shapeBoxById(page, "seed-1")).toEqual(home);

    await page.keyboard.down("Space");
    await dragBy(page, start, { x: start.x - 40, y: start.y + 30 });
    await page.keyboard.up("Space");
    const spaced = await shapeBoxById(page, "seed-1");
    expect(spaced.x).toBeCloseTo(home.x - 40, 0);
    expect(spaced.y).toBeCloseTo(home.y + 30, 0);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(start.x + 25, start.y + 15, { steps: 5 });
    await page.mouse.up({ button: "middle" });
    const middle = await shapeBoxById(page, "seed-1");
    expect(middle.x).toBeCloseTo(spaced.x + 25, 0);
    expect(middle.y).toBeCloseTo(spaced.y + 15, 0);

    await page.mouse.move(start.x, start.y);
    await page.mouse.wheel(20, 50);
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).y).toBeCloseTo(middle.y - 50, 0);
    expect((await shapeBoxById(page, "seed-1")).x).toBeCloseTo(middle.x - 20, 0);
    // Panning does not edit the board.
    await canvas.locator('[data-shape-id="seed-1"]').click();
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("80");
  });

  test("the hand tool pans, even over a shape, and Space does not pan while a button has focus", async ({ page }) => {
    const canvas = await open(page);
    const home = await shapeBoxById(page, "seed-1");
    const inspectorX = page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position");
    await page.keyboard.press("h");
    await expect(canvas).toHaveAttribute("data-tool", "hand");
    await dragBy(page, centre(home), { x: centre(home).x + 50, y: centre(home).y + 20 });
    const panned = await shapeBoxById(page, "seed-1");
    expect(panned.x).toBeCloseTo(home.x + 50, 0);
    expect(panned.y).toBeCloseTo(home.y + 20, 0);
    // The shape did not move inside the board.
    await expect(inspectorX).toHaveValue("80");
    await page.keyboard.press("v");

    // Focus on a button: Space belongs to the button, so a drag is a marquee and nothing pans.
    const zoomIn = canvas.getByRole("button", { name: "Zoom in" });
    await zoomIn.focus();
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    const at = { x: stage.x + stage.width - 80, y: stage.y + 80 };
    await page.keyboard.down("Space");
    await dragBy(page, at, { x: at.x - 40, y: at.y + 30 });
    await page.keyboard.up("Space");
    expect(await shapeBoxById(page, "seed-1")).toEqual(panned);
  });

  test("arrow keys with nothing selected pan the view", async ({ page }) => {
    const canvas = await open(page);
    const home = await shapeBoxById(page, "seed-1");
    // With a selection the arrows still nudge it, and the view stays.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toHaveValue("81");
    await page.keyboard.press("ControlOrMeta+Z");
    await page.keyboard.press("Escape");
    await expect(selected(canvas)).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x).toBeCloseTo(home.x - 40, 0);
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).y).toBeCloseTo(home.y - 40, 0);
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x).toBeCloseTo(home.x - 40 + 200, 0);
    await page.keyboard.press("ArrowUp");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).y).toBeCloseTo(home.y, 0);
  });

  test("Delete with nothing selected leaves the browser default alone", async ({ page }) => {
    const canvas = await open(page);
    const press = () =>
      page.evaluate(() => {
        const event = new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      });
    expect(await press()).toBe(true);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(selected(canvas)).toHaveCount(0);
    expect(await press()).toBe(false);
  });

  test("dragging one of three selected shapes moves all three", async ({ page }) => {
    const canvas = await open(page);
    const { from, to } = await marqueeAround(page);
    await dragBy(page, from, to);
    await expect(selected(canvas)).toHaveCount(3);
    const ids = ["seed-1", "seed-2", "seed-3", "seed-4"];
    const before = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    const grab = centre(before[1]);
    await dragBy(page, grab, { x: grab.x + 60, y: grab.y + 40 });
    const after = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    for (const index of [0, 1, 2]) {
      expect(after[index].x).toBeCloseTo(before[index].x + 60, 0);
      expect(after[index].y).toBeCloseTo(before[index].y + 40, 0);
    }
    // The unselected one stayed, and the three are still selected.
    expect(after[3]).toEqual(before[3]);
    await expect(selected(canvas)).toHaveCount(3);
    // One gesture is one history step.
    await page.keyboard.press("ControlOrMeta+Z");
    const undone = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    expect(undone).toEqual(before);
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    expect((await shapeBoxById(page, "seed-3")).y).toBeCloseTo(before[2].y + 40, 0);
  });

  test("a drag on an unselected shape selects it first, and a plain click on one of several collapses to it", async ({ page }) => {
    const canvas = await open(page);
    const d = await shapeBoxById(page, "seed-4");
    await dragBy(page, centre(d), { x: centre(d).x + 30, y: centre(d).y + 20 });
    await expect(selected(canvas)).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-4"]')).toHaveAttribute("data-selected", "true");
    expect((await shapeBoxById(page, "seed-4")).x).toBeCloseTo(d.x + 30, 0);

    const { from, to } = await marqueeAround(page);
    await dragBy(page, from, to);
    await expect(selected(canvas)).toHaveCount(3);
    const b = await shapeBoxById(page, "seed-2");
    await page.mouse.click(centre(b).x, centre(b).y);
    await expect(selected(canvas)).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    expect(await shapeBoxById(page, "seed-2")).toEqual(b);
  });

  test("a locked shape in the selection stays put", async ({ page }) => {
    const canvas = await open(page, [
      { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
      { x: 260, y: 80, w: 120, h: 80, text: "Card B" },
      { x: 80, y: 200, w: 120, h: 80, text: "Locked C", locked: true },
    ]);
    // Layers reaches a locked shape; Shift-click on the canvas adds the others.
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer rect" }).nth(0).click();
    await canvas.locator('[data-shape-id="seed-1"]').click({ modifiers: ["Shift"] });
    await canvas.locator('[data-shape-id="seed-2"]').click({ modifiers: ["Shift"] });
    await expect(selected(canvas)).toHaveCount(3);
    const ids = ["seed-1", "seed-2", "seed-3"];
    const before = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    const grab = centre(before[0]);
    await dragBy(page, grab, { x: grab.x + 50, y: grab.y + 30 });
    const after = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    for (const index of [0, 1]) {
      expect(after[index].x).toBeCloseTo(before[index].x + 50, 0);
      expect(after[index].y).toBeCloseTo(before[index].y + 30, 0);
    }
    expect(after[2]).toEqual(before[2]);
    // A marquee over all three takes the two that are free.
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + stage.width - 60, stage.y + 60);
    await dragBy(page, { x: stage.x + 4, y: stage.y + 4 }, { x: stage.x + stage.width - 100, y: stage.y + stage.height - 140 });
    await expect(selected(canvas)).toHaveCount(2);
    await expect(canvas.locator('[data-shape-id="seed-3"]')).not.toHaveAttribute("data-selected", "true");
  });

  test("in an open slide the empty drag pans, and names Freeform once", async ({ page }) => {
    const canvas = await open(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
      ],
      { mode: "slides", slide: /Slide 1\b/ },
    );
    const frame = await shapeBoxById(page, "seed-1");
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    const start = { x: stage.x + stage.width / 2, y: Math.min(stage.y + stage.height - 140, frame.y + frame.height + 60) };
    await dragBy(page, start, { x: start.x + 50, y: start.y - 20 });
    const moved = await shapeBoxById(page, "seed-1");
    expect(moved.x).toBeCloseTo(frame.x + 50, 0);
    expect(moved.y).toBeCloseTo(frame.y - 20, 0);
    const note = page.getByRole("status").getByText("Switch to Freeform to select several, snap, align or group.");
    await expect(note).toBeVisible();
    // A second drag pans too, and does not say it again.
    await dragBy(page, start, { x: start.x + 30, y: start.y });
    expect((await shapeBoxById(page, "seed-1")).x).toBeCloseTo(moved.x + 30, 0);
    await settle(page);
    await expect(note).toHaveCount(1);
    // Nothing got selected by the drag.
    await expect(selected(canvas)).toHaveCount(1);
  });
});

test.describe("Draw", () => {
  // One card far from the drawing area, so the stroke starts on empty canvas.
  const cardOnly: Partial<Shape>[] = [{ x: 80, y: 80, w: 120, h: 80, text: "Card A" }];

  async function open(page: Page, shapes: Partial<Shape>[] = cardOnly, opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return { boardId, canvas };
  }
  const drawings = (canvas: ReturnType<Page["getByRole"]>) => canvas.getByLabel("Drawing", { exact: true });
  const shapesIn = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator("[data-shape-id]");

  /** A curve in screen pixels with several mouse steps. Leaves the button down when `release` is false. */
  async function curve(page: Page, canvas: ReturnType<Page["getByRole"]>, opts: { release?: boolean } = {}) {
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    const at = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y - 40, { steps: 10 });
    await page.mouse.move(at.x + 120, at.y + 10, { steps: 10 });
    await page.mouse.move(at.x + 180, at.y - 30, { steps: 10 });
    if (opts.release !== false) await page.mouse.up();
    return at;
  }

  test("Draw makes a stroke that survives Save and reload", async ({ page }) => {
    const { boardId, canvas } = await open(page);
    await page.keyboard.press("p");
    await expect(canvas).toHaveAttribute("data-tool", "draw");
    const at = await curve(page, canvas);
    await expect(drawings(canvas)).toHaveCount(1);
    await expect(shapesIn(canvas)).toHaveCount(2);
    // The new drawing is the selection, and the polyline is on screen.
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(drawings(canvas).locator("polyline")).toHaveCount(1);
    const box = await drawings(canvas).boundingBox();
    if (!box) throw new Error("No drawing box");
    expect(box.x).toBeLessThanOrEqual(at.x);
    expect(box.x + box.width).toBeGreaterThanOrEqual(at.x + 180);
    // One history step.
    await page.keyboard.press("ControlOrMeta+Z");
    await expect(drawings(canvas)).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect(drawings(canvas)).toHaveCount(1);
    const sent = page.waitForResponse((response) => response.url().includes(`/boards/${boardId}`) && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await sent;
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(drawings(canvas)).toHaveCount(1);
    const read = await readBoard(page, boardId);
    const drawn = read.shapes.filter((shape) => shape.kind === "draw");
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.points?.length ?? 0).toBeGreaterThan(1);
  });

  test("the Stroke color edits the drawing and undoes as one step", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    await curve(page, canvas);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    const color = inspector.getByLabel("Stroke", { exact: true });
    await expect(color).toBeVisible();
    await color.fill("#ff0000");
    await color.fill("#00aa00");
    await expect(drawings(canvas).locator("polyline")).toHaveCSS("stroke", "rgb(0, 170, 0)");
    // The two edits were one step: one undo is back to the ink default, with the drawing still there. (The field has focus, so the toolbar button undoes.)
    await history(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(drawings(canvas).locator("polyline")).toHaveCSS("stroke", "rgb(38, 37, 30)");
    await expect(drawings(canvas)).toHaveCount(1);
  });

  test("Esc cancels a stroke", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    await curve(page, canvas, { release: false });
    // The stroke is live: the tool is armed and the preview is on screen, so the Esc below is what stops it.
    await expect(canvas).toHaveAttribute("data-tool", "draw");
    await expect(canvas.locator("[data-stroke-preview] polyline")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await page.mouse.move(400, 400, { steps: 3 });
    await page.mouse.up();
    await expect(drawings(canvas)).toHaveCount(0);
    await expect(shapesIn(canvas)).toHaveCount(1);
    // Positive control: the same drag without Esc draws.
    await page.keyboard.press("p");
    await expect(canvas).toHaveAttribute("data-tool", "draw");
    await curve(page, canvas);
    await expect(drawings(canvas)).toHaveCount(1);
  });

  test("the live stroke paints above the shapes", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    await curve(page, canvas, { release: false });
    const preview = canvas.locator("[data-stroke-preview]");
    await expect(preview).toHaveCount(1);
    const layers = await canvas.evaluate((stage) => {
      const z = (node: Element) => Number.parseInt(getComputedStyle(node).zIndex, 10);
      const shapes = [...stage.querySelectorAll("[data-shape-id]")].map(z).filter((value) => !Number.isNaN(value));
      const live = stage.querySelector("[data-stroke-preview]");
      return { preview: live ? z(live) : Number.NaN, shapes };
    });
    expect(layers.shapes.length).toBeGreaterThan(0);
    expect(layers.preview).toBeGreaterThan(Math.max(...layers.shapes));
    await page.mouse.up();
    await expect(drawings(canvas)).toHaveCount(1);
  });

  test("at 375 px nothing draws", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    await expect(canvas).toHaveAttribute("data-tool", "select");
    await curve(page, canvas, { release: false });
    await expect(canvas.locator("[data-stroke-preview]")).toHaveCount(0);
    await page.mouse.up();
    await expect(drawings(canvas)).toHaveCount(0);
    await expect(shapesIn(canvas)).toHaveCount(1);
  });

  test("a click without movement draws nothing", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await expect(drawings(canvas)).toHaveCount(0);
    await expect(shapesIn(canvas)).toHaveCount(1);
    // A tiny wiggle under the drag slop is a click too.
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width / 2 + 2, stage.y + stage.height / 2 + 1);
    await page.mouse.up();
    await expect(shapesIn(canvas)).toHaveCount(1);
  });

  test("the tool returns to Move after one stroke", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("p");
    await expect(canvas).toHaveAttribute("data-tool", "draw");
    await curve(page, canvas);
    await expect(drawings(canvas)).toHaveCount(1);
    await expect(canvas).toHaveAttribute("data-tool", "select");
  });

  test("a stroke can start over a shape", async ({ page }) => {
    const { canvas } = await open(page);
    const card = await shapeBoxById(page, "seed-1");
    await page.keyboard.press("p");
    await dragBy(page, { x: card.x + 20, y: card.y + 20 }, { x: card.x + 90, y: card.y + 60 });
    await expect(drawings(canvas)).toHaveCount(1);
    // The card did not move.
    expect(await shapeBoxById(page, "seed-1")).toEqual(card);
  });

  test("in Slides the Draw tool draws nothing and says to switch to Freeform", async ({ page }) => {
    const { canvas } = await open(page, [{ kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true }], { mode: "slides", slide: /Slide 1\b/ });
    await page.keyboard.press("p");
    await curve(page, canvas);
    await expect(page.getByText("Switch to Freeform to draw.")).toBeVisible();
    await expect(drawings(canvas)).toHaveCount(0);
    const read = await readBoard(page, (await page.evaluate(() => location.pathname)).split("/").at(-1) ?? "");
    expect(read.shapes.filter((shape) => shape.kind === "draw")).toHaveLength(0);
  });
});

test.describe("Toolbar", () => {
  const texts: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 260, y: 80, w: 120, h: 80, text: "Card B" },
    { kind: "frame", x: 80, y: 220, w: 240, h: 140, text: "" },
    { kind: "text", parentId: "seed-3", x: 12, y: 12, w: 100, h: 30, text: "Inner note", fill: "transparent" },
    { kind: "text", x: 440, y: 220, w: 160, h: 40, text: "Loose note", fill: "transparent" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = texts) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const pillOf = (canvas: ReturnType<Page["getByRole"]>) => canvas.getByRole("toolbar", { name: "Canvas tools" });
  const names = (group: ReturnType<Page["getByRole"]>) => group.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? button.textContent?.trim() ?? ""));
  type Box = { x: number; y: number; width: number; height: number };
  const inside = (box: Box, outer: Box) => box.x >= outer.x - 0.5 && box.y >= outer.y - 0.5 && box.x + box.width <= outer.x + outer.width + 0.5 && box.y + box.height <= outer.y + outer.height + 0.5;
  const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

  test("the pill lists Move, Frame, Shape, Text, Draw, Comment, Chat and Generate in order", async ({ page }) => {
    const canvas = await open(page);
    const pill = pillOf(canvas);
    expect(await names(pill)).toEqual(["Move", "Frame", "Frame sizes", "Rectangle", "More shapes", "Text", "Draw", "Comment", "Chat", "Generate"]);
    // Titles come from the shortcut table.
    await expect(pill.getByRole("button", { name: "Move", exact: true })).toHaveAttribute("title", "Move (V)");
    await expect(pill.getByRole("button", { name: "Frame", exact: true })).toHaveAttribute("title", "Frame (F)");
    await expect(pill.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute("title", "Rectangle (R)");
    await expect(pill.getByRole("button", { name: "Text", exact: true })).toHaveAttribute("title", "Text (T)");
    await expect(pill.getByRole("button", { name: "Draw", exact: true })).toHaveAttribute("title", "Draw (P)");
    await expect(pill.getByRole("button", { name: "Comment", exact: true })).toHaveAttribute("title", "Comment (C)");
    await expect(pill.getByRole("button", { name: "Generate", exact: true })).toHaveAttribute("title", "Generate. Sample draft, teacher review required.");
    await expect(pill.getByRole("button", { name: "Move", exact: true })).toHaveAttribute("aria-pressed", "true");
    // Undo and Redo are not in the pill.
    await expect(pill.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(pill.getByRole("button", { name: "Redo" })).toHaveCount(0);
  });

  test("Undo and Redo sit bottom-right and disable when empty", async ({ page }) => {
    const canvas = await open(page);
    const cluster = canvas.getByRole("group", { name: "History and zoom" });
    expect(await names(cluster)).toEqual(["Undo", "Redo", "Zoom out", expect.stringMatching(/^Reset zoom from \d+%$/) as unknown as string, "Zoom in"]);
    const undo = cluster.getByRole("button", { name: "Undo", exact: true });
    const redo = cluster.getByRole("button", { name: "Redo", exact: true });
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    const stage = await canvas.boundingBox();
    const box = await cluster.boundingBox();
    if (!stage || !box) throw new Error("No boxes");
    expect(box.x).toBeGreaterThan(stage.x + stage.width / 2);
    expect(box.y).toBeGreaterThan(stage.y + stage.height / 2);
    const a = await shapeBoxById(page, "seed-1");
    await dragBy(page, { x: a.x + a.width / 2, y: a.y + a.height / 2 }, { x: a.x + a.width / 2 + 60, y: a.y + a.height / 2 });
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
  });

  test("Shape menu picks Ellipse and a click places an ellipse; O does the same", async ({ page }) => {
    const canvas = await open(page);
    const pill = pillOf(canvas);
    const shapes = canvas.locator("[data-shape-id]");
    const before = await shapes.count();
    await pill.getByRole("button", { name: "More shapes" }).click();
    const menu = page.getByRole("menu", { name: "Shape" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveText([/^Rectangle\s*R$/, /^Ellipse\s*O$/]);
    await menu.getByRole("menuitem", { name: /^Ellipse/ }).click();
    await expect(menu).toBeHidden();
    // The button now shows the last choice, and the tool is on.
    await expect(canvas).toHaveAttribute("data-tool", "ellipse");
    await expect(pill.getByRole("button", { name: "Ellipse", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(pill.getByRole("button", { name: "Rectangle", exact: true })).toHaveCount(0);
    // A click on empty canvas places an ellipse, selects it and hands the tool back to Move.
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + stage.width - 200, stage.y + 120);
    await expect(shapes).toHaveCount(before + 1);
    await expect(canvas).toHaveAttribute("data-tool", "select");
    const placed = canvas.locator('[data-selected="true"]');
    await expect(placed).toHaveCount(1);
    expect(await placed.evaluate((node) => getComputedStyle(node).borderRadius)).toBe("50%");
    expect(await placed.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgb(255, 255, 255)");
    // The Shape button keeps the last choice but is no longer pressed.
    await expect(pill.getByRole("button", { name: "Ellipse", exact: true })).toHaveAttribute("aria-pressed", "false");
    // O does the same.
    await page.keyboard.press("r");
    await expect(pill.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("o");
    await expect(pill.getByRole("button", { name: "Ellipse", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.mouse.click(stage.x + stage.width - 200, stage.y + 300);
    await expect(shapes).toHaveCount(before + 2);
    const again = canvas.locator('[data-selected="true"]');
    await expect(again).toHaveCount(1);
    expect(await again.evaluate((node) => getComputedStyle(node).borderRadius)).toBe("50%");
  });

  test("the Shape menu leaves the board alone: arrows, Esc, Delete and letters belong to the menu", async ({ page }) => {
    const canvas = await open(page);
    const pill = pillOf(canvas);
    const caret = pill.getByRole("button", { name: "More shapes" });
    const card = await shapeBoxById(page, "seed-1");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
    await caret.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Shape" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^Rectangle/ })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("f");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(caret).toBeFocused();
    await expect(canvas).toHaveAttribute("data-tool", "select");
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    expect(await shapeBoxById(page, "seed-1")).toEqual(card);
    // The caret toggles: a second press while open closes it.
    await caret.click();
    await expect(menu).toBeVisible();
    await caret.click();
    await expect(menu).toBeHidden();
  });

  for (const width of [1440, 1000]) {
    test(`Chat focuses the agent prompt at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const canvas = await open(page);
      if (width >= 1024) await page.getByRole("tab", { name: "Layers" }).click();
      else await expect(page.getByLabel("Agent prompt")).toBeHidden();
      await pillOf(canvas).getByRole("button", { name: "Chat", exact: true }).click();
      await expect(page.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByLabel("Agent prompt")).toBeVisible();
      await expect(page.locator("#agent-prompt")).toBeFocused();
      // The pane changed with it on a compact screen.
      if (width < 1024) await expect(canvas).toBeHidden();
    });
  }

  test("Generate from the toolbar adds a frame with the sample note and one log line", async ({ page }) => {
    const canvas = await open(page, texts.slice(0, 2));
    const drafted = page.getByText("Drafted 1 frame", { exact: true });
    const notes = page.getByText("Sample draft. No file was read. Teacher review required.", { exact: true });
    const [draftedBefore, notesBefore] = [await drafted.count(), await notes.count()];
    await page.getByLabel("Agent prompt").fill("Plan the week");
    await pillOf(canvas).getByRole("button", { name: "Generate", exact: true }).click();
    await expect(canvas.getByText("Plan the week")).toHaveCount(1);
    await expect(drafted).toHaveCount(draftedBefore + 1);
    await expect(notes).toHaveCount(notesBefore + 1);
    await expect(page.getByLabel("Agent prompt")).toHaveValue("");
    // One step: a single Undo takes the frame and the log back.
    await history(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas.getByText("Plan the week")).toHaveCount(0);
    await expect(drafted).toHaveCount(draftedBefore);
  });

  test("Generate with nothing selected and no prompt focuses the prompt", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("Escape");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(0);
    const notes = page.getByText("Sample draft. No file was read. Teacher review required.", { exact: true });
    const before = await notes.count();
    await page.getByRole("tab", { name: "Layers" }).click();
    await pillOf(canvas).getByRole("button", { name: "Generate", exact: true }).click();
    await expect(page.locator("#agent-prompt")).toBeFocused();
    await expect(notes).toHaveCount(before);
  });

  test("Generate revises the selected frame", async ({ page }) => {
    const canvas = await open(page);
    // The frame's padding, clear of its text part, selects the frame itself.
    const frame = await shapeBoxById(page, "seed-3");
    await page.mouse.click(frame.x + frame.width - 20, frame.y + frame.height - 20);
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveAttribute("data-selected", "true");
    const notes = page.getByText("Sample draft. No file was read. Teacher review required.", { exact: true });
    const before = await notes.count();
    await pillOf(canvas).getByRole("button", { name: "Generate", exact: true }).click();
    await expect(canvas.getByText("Inner note (Sample revision, check before use.)")).toHaveCount(1);
    await expect(notes).toHaveCount(before + 1);
  });

  test("Generate revises every selected frame and text in one step", async ({ page }) => {
    const canvas = await open(page);
    await canvas.locator('[data-shape-id="seed-4"]').click();
    await canvas.locator('[data-shape-id="seed-5"]').click({ modifiers: ["Shift"] });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);
    const notes = page.getByText("Sample draft. No file was read. Teacher review required.", { exact: true });
    const before = await notes.count();
    await pillOf(canvas).getByRole("button", { name: "Generate", exact: true }).click();
    await expect(canvas.getByText("Inner note (Sample revision, check before use.)")).toHaveCount(1);
    await expect(canvas.getByText("Loose note (Sample revision, check before use.)")).toHaveCount(1);
    await expect(notes).toHaveCount(before + 1);
    await history(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas.getByText("Inner note", { exact: true })).toHaveCount(1);
    await expect(canvas.getByText("Loose note", { exact: true })).toHaveCount(1);
    await expect(notes).toHaveCount(before);
  });

  for (const [width, height] of [[768, 900], [375, 812]] as const) {
    test(`the pill fits inside the canvas at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const canvas = await open(page);
      const stage = await canvas.boundingBox();
      const pillBox = await pillOf(canvas).boundingBox();
      const clusterBox = await canvas.getByRole("group", { name: "History and zoom" }).boundingBox();
      if (!stage || !pillBox || !clusterBox) throw new Error("No boxes");
      expect(inside(pillBox, stage)).toBe(true);
      expect(inside(clusterBox, stage)).toBe(true);
      expect(apart(pillBox, clusterBox)).toBe(true);
      for (const button of await pillOf(canvas).getByRole("button").all()) {
        const box = await button.boundingBox();
        if (!box) throw new Error("No button box");
        expect(inside(box, stage)).toBe(true);
      }
      const cluster = canvas.getByRole("group", { name: "History and zoom" });
      if (width === 375) {
        // View-only: Move and Chat in the pill, zoom only in the cluster.
        expect(await names(pillOf(canvas))).toEqual(["Move", "Chat"]);
        expect(await names(cluster)).toEqual(["Zoom out", expect.stringMatching(/^Reset zoom from \d+%$/) as unknown as string, "Zoom in"]);
      } else {
        expect(await names(pillOf(canvas))).toHaveLength(10);
        await expect(cluster.getByRole("button", { name: "Undo" })).toBeVisible();
      }
    });
  }

  // The canvas is the window minus 52 (rail) and 564 (panels): 1380 gives 764 and 1406 gives 790, the range where the two used to overlap.
  // 1436 and 1437 give 820 and 821, either side of the width where the cluster lifts.
  for (const width of [1100, 1380, 1406, 1436, 1437, 1440]) {
    test(`the pill and the zoom cluster stay apart at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const canvas = await open(page);
      const pillBox = await pillOf(canvas).boundingBox();
      const clusterBox = await canvas.getByRole("group", { name: "History and zoom" }).boundingBox();
      const stage = await canvas.boundingBox();
      if (!pillBox || !clusterBox || !stage) throw new Error("No boxes");
      expect(apart(pillBox, clusterBox)).toBe(true);
      expect(inside(pillBox, stage) && inside(clusterBox, stage)).toBe(true);
      // Side by side they keep a gap of at least 8 px; stacked, the cluster is clear above the pill.
      const beside = clusterBox.y + clusterBox.height > pillBox.y;
      if (beside) expect(clusterBox.x - (pillBox.x + pillBox.width)).toBeGreaterThanOrEqual(8);
      else expect(pillBox.y - (clusterBox.y + clusterBox.height)).toBeGreaterThanOrEqual(8);
    });
  }
});

test.describe("Clipboard", () => {
  const board: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 260, y: 80, w: 120, h: 80, text: "Card B" },
    { kind: "frame", x: 80, y: 240, w: 240, h: 140, text: "" },
    { kind: "text", parentId: "seed-3", x: 12, y: 12, w: 100, h: 30, text: "Inner note", fill: "transparent" },
  ];
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const shapesOf = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator("[data-shape-id]");
  const selectedOf = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator('[data-selected="true"]');

  async function open(page: Page, shapes: Partial<Shape>[] = board, opts: { mode?: "freeform" | "slides"; title?: string } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return { boardId, canvas };
  }

  test("copy and paste a shape between boards", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await login(page, "faculty");
    const alpha = await seedBoard(page, [{ x: 80, y: 80, w: 120, h: 80, text: "Card A" }], { title: "Board Alpha" });
    await seedBoard(page, [{ x: 300, y: 200, w: 120, h: 80, text: "Card B" }], { title: "Board Beta" });
    await page.goto(`/space/${alpha}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();

    // A sentinel on the system clipboard, and a spy on every call the page makes to it.
    await page.evaluate(async () => {
      await navigator.clipboard.writeText("sentinel");
      const calls: string[] = [];
      const clip = navigator.clipboard as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ["read", "readText", "write", "writeText"]) {
        const original = clip[name].bind(navigator.clipboard);
        clip[name] = (...args: unknown[]) => {
          calls.push(name);
          return original(...args);
        };
      }
      Object.assign(window, { clipCalls: calls, stillHere: true });
    });

    await expect(inspector(page).getByLabel("X position")).toHaveValue("80");
    await page.keyboard.press("ControlOrMeta+c");
    await expect(page.getByText("Copied", { exact: true })).toBeVisible();
    await expect(shapesOf(canvas)).toHaveCount(1);

    // In-app navigation: the same document, so the page's own state is still there.
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.getByRole("link", { name: "Board Beta" }).click();
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue("Board Beta");
    await expect(canvas.getByLabel("Card B", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { stillHere?: boolean }).stillHere)).toBe(true);
    await expect(shapesOf(canvas)).toHaveCount(1);

    await page.keyboard.press("ControlOrMeta+v");
    await expect(page.getByText("Pasted", { exact: true })).toBeVisible();
    await expect(shapesOf(canvas)).toHaveCount(2);
    await expect(canvas.getByLabel("Card A", { exact: true })).toHaveCount(1);
    await expect(selectedOf(canvas)).toHaveCount(1);
    await expect(inspector(page).getByLabel("X position")).toHaveValue("90");
    await expect(inspector(page).getByLabel("Y position")).toHaveValue("90");

    // The system clipboard was never read or written by the page.
    expect(await page.evaluate(() => (window as unknown as { clipCalls: string[] }).clipCalls)).toEqual([]);
    expect(await page.evaluate(() => Clipboard.prototype.readText.call(navigator.clipboard))).toBe("sentinel");
  });

  test("three pastes land 10, 20 and 30 from the original", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+c");
    for (const wanted of ["90", "100", "110"]) {
      await page.keyboard.press("ControlOrMeta+v");
      await expect(inspector(page).getByLabel("X position")).toHaveValue(wanted);
    }
    await expect(shapesOf(canvas)).toHaveCount(7);
    // One history step each: three undos take all three away.
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("ControlOrMeta+z");
    await expect(shapesOf(canvas)).toHaveCount(4);
  });

  test("Cmd+D duplicates and selects the copy", async ({ page }) => {
    const { canvas } = await open(page);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("ControlOrMeta+d");
    await expect(shapesOf(canvas)).toHaveCount(5);
    await expect(selectedOf(canvas)).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).not.toHaveAttribute("data-selected", "true");
    await expect(inspector(page).getByLabel("X position")).toHaveValue("90");
    await expect(inspector(page).getByLabel("Y position")).toHaveValue("90");
    // No toast for a duplicate.
    await expect(page.getByText(/^(Copied|Pasted|Cut)$/)).toHaveCount(0);
    // The original stays put, and the copy is one history step.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(shapesOf(canvas)).toHaveCount(4);
    await expect(canvas.getByLabel("Card A", { exact: true })).toHaveCount(1);
    await expect(selectedOf(canvas)).toHaveCount(0);
  });

  test("Cmd+X cuts and Undo restores", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+x");
    await expect(page.getByText("Cut", { exact: true })).toBeVisible();
    await expect(shapesOf(canvas)).toHaveCount(3);
    await expect(canvas.getByLabel("Card A", { exact: true })).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(shapesOf(canvas)).toHaveCount(4);
    await expect(canvas.getByLabel("Card A", { exact: true })).toHaveCount(1);
    // What was cut can be pasted.
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(shapesOf(canvas)).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+v");
    await expect(shapesOf(canvas)).toHaveCount(4);
    await expect(canvas.getByLabel("Card A", { exact: true })).toHaveCount(1);
  });

  test("pasting a frame keeps its text and survives Save and reload", async ({ page }) => {
    const { boardId, canvas } = await open(page);
    await canvas.locator('[data-shape-id="seed-3"]').click({ position: { x: 200, y: 110 } });
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect(shapesOf(canvas)).toHaveCount(6);
    await expect(canvas.getByLabel("Inner note", { exact: true })).toHaveCount(2);
    await page.getByRole("tab", { name: "Layers" }).click();
    const layers = page.getByRole("button", { name: /^Layer / });
    await expect(layers).toHaveCount(6);

    const sent = page.waitForResponse(isBoardPut);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await sent;
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await page.getByRole("tab", { name: "Layers" }).click();
    await expect(layers).toHaveCount(6);
    await expect(shapesOf(canvas)).toHaveCount(6);

    const read = await readBoard(page, boardId);
    const frames = read.shapes.filter((shape) => shape.kind === "frame");
    expect(frames).toHaveLength(2);
    const copy = frames.find((frame) => frame.id !== "seed-3");
    expect(read.shapes.filter((shape) => shape.parentId === copy?.id)).toHaveLength(1);
    expect(read.shapes.filter((shape) => shape.parentId === "seed-3")).toHaveLength(1);
    expect(copy?.x).toBe(90);
  });

  test("keys do nothing while typing in the Board title", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+c");
    const title = page.getByRole("textbox", { name: "Board title" });
    await title.focus();
    for (const key of ["c", "x", "v", "d"]) {
      const prevented = await title.evaluate((field, letter) => {
        const event = new KeyboardEvent("keydown", { key: letter, code: `Key${letter.toUpperCase()}`, ctrlKey: true, metaKey: true, bubbles: true, cancelable: true });
        field.dispatchEvent(event);
        return event.defaultPrevented;
      }, key);
      expect(prevented).toBe(false);
    }
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(4);
    // The same chord on the canvas is taken by the board.
    const taken = await page.evaluate(() => {
      const event = new KeyboardEvent("keydown", { key: "d", code: "KeyD", ctrlKey: true, metaKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(taken).toBe(true);
    await expect(shapesOf(canvas)).toHaveCount(5);
  });

  test("selected text keeps its native copy, and a shape is copied again once it is clicked", async ({ page }) => {
    const { canvas } = await open(page);
    const panel = inspector(page);
    // Words selected in the inspector, outside the canvas.
    await panel.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    expect(await page.evaluate(() => window.getSelection()?.toString().trim().length ?? 0)).toBeGreaterThan(0);
    const prevented = await page.evaluate(() => {
      const event = new KeyboardEvent("keydown", { key: "c", code: "KeyC", ctrlKey: true, metaKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(false);
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+x");
    await settle(page);
    await expect(page.getByText(/^(Copied|Cut)$/)).toHaveCount(0);
    await expect(shapesOf(canvas)).toHaveCount(4);
    // Nothing reached the board's clipboard: paste does nothing.
    await page.keyboard.press("ControlOrMeta+v");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(4);
    // Clicking a shape drops the text selection, and the same key copies the shape.
    await canvas.locator('[data-shape-id="seed-2"]').click();
    await page.keyboard.press("ControlOrMeta+c");
    await expect(page.getByText("Copied", { exact: true })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(shapesOf(canvas)).toHaveCount(5);
    await expect(canvas.getByLabel("Card B", { exact: true })).toHaveCount(2);
  });

  test("a locked shape is not cut, and its copy stays locked", async ({ page }) => {
    const { boardId, canvas } = await open(page, [{ x: 80, y: 80, w: 120, h: 80, text: "Locked card", locked: true }]);
    await page.keyboard.press("ControlOrMeta+x");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(1);
    await expect(page.getByText("Cut", { exact: true })).toHaveCount(0);
    // Nothing was put on the clipboard, so paste does nothing either.
    await page.keyboard.press("ControlOrMeta+v");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(1);
    // Copy and paste do work, and the copy is locked too.
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect(shapesOf(canvas)).toHaveCount(2);
    const sent = page.waitForResponse(isBoardPut);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await sent;
    const read = await readBoard(page, boardId);
    expect(read.shapes.map((shape) => shape.locked)).toEqual([true, true]);
  });

  test("a slide duplicates in Slides, and a part inside it says to switch", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "" },
        { kind: "text", parentId: "seed-1", x: 12, y: 12, w: 200, h: 40, text: "Slide text", fill: "transparent" },
      ],
      { mode: "slides" },
    );
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    const tiles = page.getByRole("listbox", { name: "Slides" }).getByRole("option");
    await expect(tiles).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ControlOrMeta+d");
    await expect(tiles).toHaveCount(2);
    for (const index of [0, 1]) await expect(tiles.nth(index)).toHaveAccessibleName(/Slide text/);
    await openSlide(page, /Slide text/);
    await expect(shapesOf(canvas)).toHaveCount(2);
    await canvas.getByLabel("Slide text", { exact: true }).click();
    await page.keyboard.press("ControlOrMeta+d");
    await expect(page.getByText("Switch to Freeform to select several, snap, align or group.", { exact: true })).toBeVisible();
    await expect(shapesOf(canvas)).toHaveCount(2);
    await page.getByRole("button", { name: "All slides" }).click();
    await expect(tiles).toHaveCount(2);
  });

  test("the keys do nothing on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+d");
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(4);
  });
});

test.describe("Groups", () => {
  const cards: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 300, y: 120, w: 120, h: 80, text: "Card B", rotation: 15 },
    { x: 180, y: 300, w: 160, h: 60, text: "Card C" },
  ];
  const ids = ["seed-1", "seed-2", "seed-3"];
  const shapesOf = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator("[data-shape-id]");

  async function open(page: Page, shapes: Partial<Shape>[] = cards, opts: { mode?: "freeform" | "slides" } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return { boardId, canvas };
  }

  type Box = { x: number; y: number; width: number; height: number };
  async function boxesOf(page: Page, list: string[]): Promise<Box[]> {
    const out: Box[] = [];
    for (const id of list) out.push(await shapeBoxById(page, id));
    return out;
  }
  function expectSame(actual: Box[], wanted: Box[]) {
    actual.forEach((box, index) => {
      for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(box[key] - wanted[index][key])).toBeLessThanOrEqual(0.5);
    });
  }

  test("Cmd+G groups and the layers show it nested", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+g");
    // One selected object, the group, and it holds the three cards.
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(canvas.locator('[data-selected="true"] [data-shape-id]')).toHaveCount(3);
    await page.getByRole("tab", { name: "Layers" }).click();
    const group = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Layer Group", exact: true }) });
    // Rectangles are named by kind in Layers; the three sit under the Group row.
    await expect(group.getByRole("button", { name: "Layer rect" })).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Layer rect" })).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Group size follows its contents.")).toBeVisible();
  });

  test("Cmd+Shift+G ungroups and every shape stays put", async ({ page }) => {
    const { canvas } = await open(page);
    const before = await boxesOf(page, ids);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+g");
    await expect(canvas.locator('[data-selected="true"] [data-shape-id]')).toHaveCount(3);
    expectSame(await boxesOf(page, ids), before);
    await page.keyboard.press("ControlOrMeta+Shift+g");
    // The group is gone and the three cards are the selection.
    await expect(shapesOf(canvas)).toHaveCount(3);
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(3);
    expectSame(await boxesOf(page, ids), before);
    await page.getByRole("tab", { name: "Layers" }).click();
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toHaveCount(0);
  });

  test("grouping inside a rotated frame keeps positions", async ({ page }) => {
    const { canvas } = await open(page, [
      { kind: "frame", x: 300, y: 100, w: 400, h: 300, text: "", rotation: 30 },
      { kind: "text", parentId: "seed-1", x: 30, y: 30, w: 100, h: 60, text: "Kid A" },
      { kind: "text", parentId: "seed-1", x: 200, y: 150, w: 100, h: 60, text: "Kid B", rotation: 12.5 },
      { kind: "text", parentId: "seed-1", x: 40, y: 220, w: 100, h: 60, text: "Kid C" },
    ]);
    const all = ["seed-1", "seed-2", "seed-3", "seed-4"];
    const before = await boxesOf(page, all);
    await page.getByRole("tab", { name: "Layers" }).click();
    // Layers lists topmost first, so rows are picked by name: Kid A and Kid B are the two that get grouped.
    await page.getByRole("button", { name: "Layer Kid A", exact: true }).click();
    await page.getByRole("button", { name: "Layer Kid B", exact: true }).click({ modifiers: ["Shift"] });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("ControlOrMeta+g");
    await expect(canvas.locator('[data-selected="true"] [data-shape-id]')).toHaveCount(2);
    // The group sits inside the frame, and the frame still holds all three kids.
    await expect(canvas.locator('[data-shape-id="seed-1"] [data-shape-id]')).toHaveCount(4);
    const frameGroup = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Layer Frame", exact: true }) }).first();
    await expect(frameGroup.getByRole("button", { name: "Layer Group", exact: true })).toBeVisible();
    expectSame(await boxesOf(page, all), before);
    await page.keyboard.press("ControlOrMeta+Shift+g");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);
    await expect(shapesOf(canvas)).toHaveCount(4);
    expectSame(await boxesOf(page, all), before);
  });

  test("a Layers row selects a child inside a group", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+g");
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer rect" }).nth(1).click();
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByText("Group size follows its contents.")).toHaveCount(0);
    // Moving the child refits the group box, so the other cards stay where they are.
    const before = await boxesOf(page, ["seed-1", "seed-3"]);
    const moved = await shapeBoxById(page, "seed-2");
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(async () => (await shapeBoxById(page, "seed-2")).x).toBeGreaterThan(moved.x + 5);
    expectSame(await boxesOf(page, ["seed-1", "seed-3"]), before);
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
  });

  test("a group moves its children together", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+g");
    // A click on any card selects the group, and a drag moves all three.
    const before = await boxesOf(page, ids);
    const grab = before[2];
    await dragBy(page, { x: grab.x + grab.width / 2, y: grab.y + grab.height / 2 }, { x: grab.x + grab.width / 2 + 70, y: grab.y + grab.height / 2 + 40 });
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x).toBeGreaterThan(before[0].x + 60);
    const after = await boxesOf(page, ids);
    after.forEach((box, index) => {
      expect(Math.abs(box.x - before[index].x - 70)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.y - before[index].y - 40)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.width - before[index].width)).toBeLessThanOrEqual(0.5);
    });
    await expect(canvas.locator('[data-selected="true"] [data-shape-id]')).toHaveCount(3);
  });

  test("Undo restores the shapes after a group", async ({ page }) => {
    const { canvas } = await open(page);
    const before = await boxesOf(page, ids);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+g");
    await page.getByRole("tab", { name: "Layers" }).click();
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toBeVisible();
    await history(page).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toHaveCount(0);
    await expect(shapesOf(canvas)).toHaveCount(3);
    expectSame(await boxesOf(page, ids), before);
    await history(page).getByRole("button", { name: "Redo" }).click();
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toBeVisible();
    expectSame(await boxesOf(page, ids), before);
  });

  test("on the Slides grid group refuses because frames stay at the top level", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "" },
        { kind: "frame", x: 700, y: 0, w: 640, h: 360, text: "" },
      ],
      { mode: "slides" },
    );
    await page.goto(`/space/${boardId}`);
    const grid = page.getByRole("listbox", { name: "Slides" });
    await expect(grid.getByRole("option")).toHaveCount(2);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(grid.locator('[aria-selected="true"]')).toHaveCount(2);
    await page.keyboard.press("ControlOrMeta+g");
    // The toast; the Inspector shows the same note under the disabled align buttons.
    await expect(page.getByRole("status").getByText("Frames stay on the board's top level.", { exact: true })).toBeVisible();
    await expect(grid.getByRole("option")).toHaveCount(2);
    await page.getByRole("tab", { name: "Layers" }).click();
    await expect(page.getByRole("button", { name: "Layer Group", exact: true })).toHaveCount(0);
  });

  test("the group keys do nothing while typing or on a phone", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await page.getByRole("textbox", { name: "Board title" }).focus();
    await page.keyboard.press("ControlOrMeta+g");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(3);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ControlOrMeta+g");
    await settle(page);
    await expect(shapesOf(canvas)).toHaveCount(3);
  });
});

test.describe("Context menu", () => {
  /** The empty Freeform canvas: Paste, Select all, three frame sizes and two shapes. */
  const SHORT_MENU = 7;
  const cards: Partial<Shape>[] = [
    { x: 80, y: 80, w: 160, h: 80, text: "Card A" },
    { x: 140, y: 120, w: 160, h: 80, text: "Card B" },
    { x: 420, y: 80, w: 160, h: 80, text: "Card C" },
    { kind: "frame", x: 80, y: 300, w: 320, h: 180, text: "" },
    { kind: "text", parentId: "seed-4", x: 12, y: 12, w: 160, h: 30, text: "Inner note", fill: "transparent" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = cards, opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const menuOf = (page: Page) => page.getByRole("menu", { name: "Canvas menu" });
  const shape = (canvas: ReturnType<Page["getByRole"]>, id: string) => canvas.locator(`[data-shape-id="${id}"]`);
  /** Right-click a shape at a point of its own box that no other shape covers. */
  const rightClick = (canvas: ReturnType<Page["getByRole"]>, id: string, position = { x: 20, y: 20 }) => shape(canvas, id).click({ button: "right", position });
  /** Stacking order of the shapes on the canvas: DOM order, bottom first. */
  const stack = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator("[data-shape-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape-id")));
  const item = (page: Page, name: RegExp | string) => menuOf(page).getByRole("menuitem", { name });
  const history = (page: Page) => page.getByRole("region", { name: "Canvas" }).getByRole("group", { name: "History and zoom" });

  test("right-click lists every item with its shortcut", async ({ page }) => {
    const canvas = await open(page);
    await rightClick(canvas, "seed-1");
    await expect(menuOf(page)).toBeVisible();
    const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
    const mod = mac ? "⌘" : "Ctrl+";
    const shift = mac ? "⇧" : "Shift+";
    const alt = mac ? "⌥" : "Alt+";
    const rows = await menuOf(page).getByRole("menuitem").evaluateAll((buttons) =>
      buttons.map((button) => {
        const spans = button.querySelectorAll("span");
        return [button.getAttribute("data-label"), spans.length > 1 ? (spans[spans.length - 1].textContent ?? "") : ""];
      }),
    );
    expect(rows).toEqual([
      ["Cut", `${mod}X`],
      ["Copy", `${mod}C`],
      ["Paste", `${mod}V`],
      ["Duplicate", `${mod}D`],
      ["Delete", mac ? "⌫" : "Delete"],
      ["Group", `${mod}G`],
      ["Ungroup", `${mod}${shift}G`],
      ["Bring forward", `${mod}]`],
      ["Send backward", `${mod}[`],
      ["Bring to front", `${mod}${alt}]`],
      ["Send to back", `${mod}${alt}[`],
      ["Lock", `${mod}${shift}L`],
      ["Hide", `${mod}${shift}H`],
      ["Generate from this", ""],
    ]);
    await expect(menuOf(page).getByRole("separator")).toHaveCount(4);
    // Items that do not apply are disabled: nothing to paste, one shape cannot be grouped, a shape with no group cannot be ungrouped, a plain rect has no text to revise.
    for (const name of ["Paste", "Group", "Ungroup", "Generate from this"]) await expect(item(page, new RegExp(`^${name}`))).toHaveAttribute("aria-disabled", "true");
    for (const name of ["Cut", "Copy", "Duplicate", "Delete", "Lock", "Hide"]) await expect(item(page, new RegExp(`^${name}`))).not.toHaveAttribute("aria-disabled", "true");
  });

  test("a right-click on an unselected shape selects it first, and the empty canvas shows only Paste and Select all", async ({ page }) => {
    const canvas = await open(page);
    await expect(shape(canvas, "seed-1")).toHaveAttribute("data-selected", "true");
    await rightClick(canvas, "seed-3");
    await expect(menuOf(page)).toBeVisible();
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    // A second right-click reopens the menu at the new point, on the new shape.
    const first = await menuOf(page).boundingBox();
    await rightClick(canvas, "seed-2", { x: 100, y: 60 });
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(shape(canvas, "seed-2")).toHaveAttribute("data-selected", "true");
    await expect(menuOf(page)).toBeVisible();
    const second = await menuOf(page).boundingBox();
    expect(second?.x).not.toBe(first?.x);
    // On empty canvas: the short menu.
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + 24, stage.y + 24, { button: "right" });
    await expect(menuOf(page).getByRole("menuitem")).toHaveCount(SHORT_MENU);
    await expect(item(page, /^Paste/)).toHaveAttribute("aria-disabled", "true");
    await expect(item(page, /^Select all/)).not.toHaveAttribute("aria-disabled", "true");
    await item(page, /^Select all/).click();
    await expect(menuOf(page)).toBeHidden();
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(4);
  });

  test("Bring to front changes the stacking", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    expect(await stack(canvas)).toEqual(["seed-1", "seed-2", "seed-3"]);
    await rightClick(canvas, "seed-1");
    // At the bottom: Send backward and Send to back have nothing to do.
    await expect(item(page, /^Send backward/)).toHaveAttribute("aria-disabled", "true");
    await expect(item(page, /^Send to back/)).toHaveAttribute("aria-disabled", "true");
    await item(page, /^Bring to front/).click();
    await expect(menuOf(page)).toBeHidden();
    expect(await stack(canvas)).toEqual(["seed-2", "seed-3", "seed-1"]);
    await rightClick(canvas, "seed-1");
    await expect(item(page, /^Bring to front/)).toHaveAttribute("aria-disabled", "true");
    await item(page, /^Send backward/).click();
    expect(await stack(canvas)).toEqual(["seed-2", "seed-1", "seed-3"]);
    await rightClick(canvas, "seed-1");
    await item(page, /^Bring forward/).click();
    expect(await stack(canvas)).toEqual(["seed-2", "seed-3", "seed-1"]);
    await rightClick(canvas, "seed-1");
    await item(page, /^Send to back/).click();
    expect(await stack(canvas)).toEqual(["seed-1", "seed-2", "seed-3"]);
  });

  test("the same chords reorder without the menu", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await page.keyboard.press("ControlOrMeta+]");
    expect(await stack(canvas)).toEqual(["seed-2", "seed-1", "seed-3"]);
    await page.keyboard.press("ControlOrMeta+Alt+]");
    expect(await stack(canvas)).toEqual(["seed-2", "seed-3", "seed-1"]);
    await page.keyboard.press("ControlOrMeta+[");
    expect(await stack(canvas)).toEqual(["seed-2", "seed-1", "seed-3"]);
    await page.keyboard.press("ControlOrMeta+Alt+[");
    expect(await stack(canvas)).toEqual(["seed-1", "seed-2", "seed-3"]);
  });

  test("Lock then click: the selection does not change", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await rightClick(canvas, "seed-1");
    await item(page, /^Lock/).click();
    await expect(menuOf(page)).toBeHidden();
    // The locked shape stays selected so the inspector can offer Unlock.
    await expect(shape(canvas, "seed-1")).toHaveAttribute("data-selected", "true");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByText("Locked. Unlock to edit.")).toBeVisible();
    // Pick another shape, then click the locked one: nothing changes, and a drag does not move it.
    await shape(canvas, "seed-3").click();
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    const box = await shapeBoxById(page, "seed-1");
    await page.mouse.click(box.x + 20, box.y + 20);
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await dragBy(page, { x: box.x + 20, y: box.y + 20 }, { x: box.x + 120, y: box.y + 20 });
    expect(await shapeBoxById(page, "seed-1")).toEqual(box);
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    // Right-clicking it gets the short menu and leaves the selection.
    await rightClick(canvas, "seed-1");
    await expect(menuOf(page).getByRole("menuitem")).toHaveCount(SHORT_MENU);
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("Escape");
    // Unlock from the menu: pick the locked shape from Layers, right-click it.
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer rect" }).nth(2).click();
    await expect(shape(canvas, "seed-1")).toHaveAttribute("data-selected", "true");
    await rightClick(canvas, "seed-1");
    await item(page, /^Unlock/).click();
    await expect(inspector.getByText("Locked. Unlock to edit.")).toHaveCount(0);
    await shape(canvas, "seed-3").click();
    await page.mouse.click(box.x + 20, box.y + 20);
    await expect(shape(canvas, "seed-1")).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
  });

  test("Hide removes it from the canvas and Show returns it", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await rightClick(canvas, "seed-1");
    await item(page, /^Hide/).click();
    await expect(shape(canvas, "seed-1")).toHaveCount(0);
    // A hidden shape leaves the selection.
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(0);
    // A hidden shape cannot be right-clicked, so it is picked from Layers and the menu is opened from the keyboard.
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer rect" }).nth(2).click();
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page)).toBeVisible();
    await expect(item(page, /^Hide/)).toHaveCount(0);
    await item(page, /^Show/).click();
    await expect(shape(canvas, "seed-1")).toBeVisible();
    // The chord does the same: hide, then show again from Layers.
    await shape(canvas, "seed-2").click();
    await page.keyboard.press("ControlOrMeta+Shift+h");
    await expect(shape(canvas, "seed-2")).toHaveCount(0);
    await page.getByRole("button", { name: "Layer rect" }).nth(1).click();
    await page.keyboard.press("ControlOrMeta+Shift+h");
    await expect(shape(canvas, "seed-2")).toBeVisible();
  });

  test("Generate from this revises the selected frame with the sample note", async ({ page }) => {
    const canvas = await open(page);
    const frame = await shapeBoxById(page, "seed-4");
    // The frame's padding, clear of its text part, selects the frame itself.
    await page.mouse.click(frame.x + frame.width - 20, frame.y + frame.height - 20, { button: "right" });
    await expect(shape(canvas, "seed-4")).toHaveAttribute("data-selected", "true");
    const notes = page.getByText("Sample draft. No file was read. Teacher review required.", { exact: true });
    const before = await notes.count();
    await item(page, /^Generate from this/).click();
    await expect(canvas.getByText("Inner note (Sample revision, check before use.)")).toHaveCount(1);
    await expect(notes).toHaveCount(before + 1);
    // One step.
    await history(page).getByRole("button", { name: "Undo", exact: true }).click();
    await expect(canvas.getByText("Inner note", { exact: true })).toHaveCount(1);
    await expect(notes).toHaveCount(before);
  });

  test("Shift+F10 opens the menu and Esc returns focus to the shape", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await shape(canvas, "seed-3").click();
    await expect(shape(canvas, "seed-3")).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page)).toBeVisible();
    // Opened at the selection's center.
    const box = await shapeBoxById(page, "seed-3");
    const menu = await menuOf(page).boundingBox();
    if (!menu) throw new Error("No menu box");
    expect(Math.abs(menu.x - (box.x + box.width / 2))).toBeLessThanOrEqual(2);
    // The tall menu flips above the point when it does not fit below, so the center lies on its vertical span.
    const centerY = box.y + box.height / 2;
    expect(centerY).toBeGreaterThanOrEqual(menu.y - 2);
    expect(centerY).toBeLessThanOrEqual(menu.y + menu.height + 2);
    await expect(item(page, /^Cut/)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menuOf(page)).toBeHidden();
    await expect(shape(canvas, "seed-3")).toBeFocused();
    await expect(shape(canvas, "seed-3")).toHaveAttribute("data-selected", "true");
    // The ContextMenu key does the same, and the keys inside the menu stay in the menu.
    await page.keyboard.press("ContextMenu");
    await expect(menuOf(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Delete");
    await expect(shape(canvas, "seed-3")).toBeVisible();
    await page.keyboard.press("Escape");
    // With nothing selected the menu opens in the middle of the canvas and is the short one.
    await page.keyboard.press("Escape");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(0);
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page).getByRole("menuitem")).toHaveCount(SHORT_MENU);
  });

  // WCAG 2.5.8: the carets stay 16 px, so everything they open is also on the empty canvas's right-click menu, on 24 px targets.
  test("the empty canvas menu offers every frame size and shape the carets do", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 1));
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    // The camera centres the one card, so the corner is empty.
    const emptyMenu = () => page.mouse.click(stage.x + 24, stage.y + 24, { button: "right" });
    for (const name of ["Frame sizes", "More shapes"]) await expect(page.getByRole("button", { name })).toHaveAttribute("data-equivalent", /^Canvas menu: /);
    await emptyMenu();
    await expect(menuOf(page).getByRole("menuitem")).toHaveText([/^Paste/, /^Select all/, "Frame: Slide 16:9", "Frame: A4 portrait", "Frame: Letter", /^Rectangle\s*R$/, /^Ellipse\s*O$/]);
    for (const row of await menuOf(page).getByRole("menuitem").all()) expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(24);
    await item(page, "Frame: Letter").click();
    await expect(canvas).toHaveAttribute("data-tool", "frame");
    await page.mouse.click(stage.x + 60, stage.y + 60);
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Letter", { exact: true })).toBeVisible();
    await emptyMenu();
    await item(page, /^Ellipse/).click();
    await expect(canvas).toHaveAttribute("data-tool", "ellipse");
  });

  test("an open slide's empty canvas menu offers the shapes and no frame sizes", async ({ page }) => {
    const canvas = await open(page, [{ kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true }], { mode: "slides", slide: /Slide 1\b/ });
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page).getByRole("menuitem")).toHaveText([/^Paste/, /^Select all/, /^Rectangle\s*R$/, /^Ellipse\s*O$/]);
    await item(page, /^Rectangle/).click();
    await expect(canvas).toHaveAttribute("data-tool", "rect");
  });

  test("a menu action is one undo step", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    const undo = history(page).getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeDisabled();
    await rightClick(canvas, "seed-1");
    await item(page, /^Duplicate/).click();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
    await undo.click();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(3);
    await expect(undo).toBeDisabled();
    await rightClick(canvas, "seed-1");
    await item(page, /^Bring to front/).click();
    expect(await stack(canvas)).toEqual(["seed-2", "seed-3", "seed-1"]);
    await undo.click();
    expect(await stack(canvas)).toEqual(["seed-1", "seed-2", "seed-3"]);
    await expect(undo).toBeDisabled();
    await rightClick(canvas, "seed-1");
    await item(page, /^Delete/).click();
    await expect(shape(canvas, "seed-1")).toHaveCount(0);
    await undo.click();
    await expect(shape(canvas, "seed-1")).toBeVisible();
    await expect(undo).toBeDisabled();
  });

  test("in Slides view the Freeform-only items are disabled", async ({ page }) => {
    const canvas = await open(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "" },
        { kind: "frame", x: 700, y: 0, w: 640, h: 360, text: "" },
      ],
      { mode: "slides", slide: /Slide 1\b/ },
    );
    await shape(canvas, "seed-1").click({ position: { x: 20, y: 20 } });
    await shape(canvas, "seed-1").click({ button: "right", position: { x: 20, y: 20 } });
    await expect(menuOf(page)).toBeVisible();
    const note = "Switch to Freeform to select several, snap, align or group.";
    for (const name of ["Group", "Ungroup"]) {
      await expect(item(page, new RegExp(`^${name}`))).toHaveAttribute("aria-disabled", "true");
      await expect(item(page, new RegExp(`^${name}`))).toHaveAttribute("title", note);
    }
    // Whole slides still cut, copy, reorder, lock and hide.
    for (const name of ["Cut", "Copy", "Duplicate", "Delete", "Bring forward", "Lock", "Hide"]) await expect(item(page, new RegExp(`^${name}`))).not.toHaveAttribute("aria-disabled", "true");
    await item(page, /^Group/).click({ force: true });
    // The open slide is the only frame drawn.
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    // The chord says why.
    await page.keyboard.press("ControlOrMeta+g");
    // The inspector says it too, so the toast is found by its role.
    await expect(page.getByRole("status").getByText(note, { exact: true })).toBeVisible();
  });

  test("the menu closes on wheel", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await rightClick(canvas, "seed-1");
    await expect(menuOf(page)).toBeVisible();
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.wheel(0, 60);
    await expect(menuOf(page)).toBeHidden();
  });

  test("on a phone right-click opens nothing", async ({ page }) => {
    const canvas = await open(page, cards.slice(0, 3));
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(shape(canvas, "seed-1")).toBeVisible();
    await rightClick(canvas, "seed-1");
    await expect(menuOf(page)).toHaveCount(0);
    await page.keyboard.press("Shift+F10");
    await expect(menuOf(page)).toHaveCount(0);
  });
});

test.describe("Guides and snapping", () => {
  // A sits left and above B, with no edge or center in common, so only the drags below line them up.
  const pair: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 360, y: 240, w: 200, h: 100, text: "Card B" },
  ];
  type Box = { x: number; y: number; width: number; height: number };
  const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

  async function open(page: Page, shapes: Partial<Shape>[] = pair, opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const field = (page: Page, label: string) => page.getByRole("complementary", { name: "Inspector" }).getByLabel(label);
  /** Screen pixels per board pixel, read from a shape of known width. */
  const scaleOf = async (page: Page, id: string, width: number) => (await shapeBoxById(page, id)).width / width;
  /** Presses on Card A's middle and moves by `dx` board pixels, holding the pointer there. The caller releases. */
  async function holdA(page: Page, dx: number, dy = 0, widthOfA = 120) {
    const z = await scaleOf(page, "seed-1", widthOfA);
    const from = centre(await shapeBoxById(page, "seed-1"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx * z, from.y + dy * z, { steps: 8 });
    return z;
  }

  test("dragging near another shape shows a guide and snaps", async ({ page }) => {
    const canvas = await open(page);
    // Card A's left edge ends 3 board pixels short of Card B's left edge (360).
    await holdA(page, 277);
    const guide = canvas.locator("[data-guide]");
    await expect(guide).toHaveCount(1);
    await expect(guide).toBeVisible();
    await expect(guide).toHaveAttribute("data-guide", "x");
    // The boxes are 80 px apart vertically (A ends at 160, B starts at 240).
    await expect(guide).toContainText("80 px");
    await expect(field(page, "X position")).toHaveValue("360");
    await page.mouse.up();
    await expect(field(page, "X position")).toHaveValue("360");
    await expect(field(page, "Y position")).toHaveValue("80");
  });

  test("no guide remains after release", async ({ page }) => {
    const canvas = await open(page);
    await holdA(page, 277);
    await expect(canvas.locator("[data-guide]")).toHaveCount(1);
    await page.mouse.up();
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    // The guide is not content: the drag is one undo step and nothing else is stored.
    await expect(history(page).getByRole("button", { name: "Undo" })).toBeEnabled();
    // A drag with nothing near it never shows one.
    const from = centre(await shapeBoxById(page, "seed-1"));
    await dragBy(page, from, { x: from.x, y: from.y - 200 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
  });

  test("holding Cmd turns snapping off", async ({ page }) => {
    const canvas = await open(page);
    await holdA(page, 277);
    await expect(canvas.locator("[data-guide]")).toHaveCount(1);
    await expect(field(page, "X position")).toHaveValue("360");
    // Pressing the key mid-drag, with the pointer still: the guide goes and the shape is where the pointer put it.
    await page.keyboard.down("ControlOrMeta");
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await expect(field(page, "X position")).toHaveValue("357");
    // Letting go brings it back.
    await page.keyboard.up("ControlOrMeta");
    await expect(canvas.locator("[data-guide]")).toHaveCount(1);
    await expect(field(page, "X position")).toHaveValue("360");
    await page.keyboard.down("ControlOrMeta");
    await page.mouse.up();
    await page.keyboard.up("ControlOrMeta");
    await expect(field(page, "X position")).toHaveValue("357");
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
  });

  test("holding Cmd for the whole drag never shows a guide", async ({ page }) => {
    const canvas = await open(page);
    const z = await scaleOf(page, "seed-1", 120);
    const from = centre(await shapeBoxById(page, "seed-1"));
    await page.keyboard.down("ControlOrMeta");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 277 * z, from.y, { steps: 8 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.up("ControlOrMeta");
    await expect(field(page, "X position")).toHaveValue("357");
  });

  test("the snap distance is 4 screen pixels at 50% zoom", async ({ page }) => {
    const canvas = await open(page);
    // At 100% a gap of 7 board pixels is 7 screen pixels: too far.
    await holdA(page, 273);
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await page.mouse.up();
    await expect(field(page, "X position")).toHaveValue("353");
    // Three steps out is 51%: 4 screen pixels are now 7.8 board pixels.
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("ControlOrMeta+-");
    const label = canvas.getByRole("button", { name: /^Reset zoom from/ });
    await expect(label).toHaveText("51%");
    const z = await scaleOf(page, "seed-1", 120);
    expect(z).toBeCloseTo(0.512, 2);
    // 3 board pixels back puts the left edge 10 short of Card B (5 screen pixels): no snap.
    const from = centre(await shapeBoxById(page, "seed-1"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 3 * z, from.y, { steps: 4 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await page.mouse.up();
    const far = Number(await field(page, "X position").inputValue());
    expect(far).toBeGreaterThanOrEqual(348);
    expect(far).toBeLessThanOrEqual(352);
    // 4 board pixels forward puts it 6 short (3 screen pixels): it snaps, though 6 is more than 4 board pixels.
    const again = centre(await shapeBoxById(page, "seed-1"));
    await page.mouse.move(again.x, again.y);
    await page.mouse.down();
    await page.mouse.move(again.x + (360 - far - 6) * z, again.y, { steps: 4 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(1);
    await page.mouse.up();
    await expect(field(page, "X position")).toHaveValue("360");
  });

  test("resizing snaps the dragged edge", async ({ page }) => {
    const canvas = await open(page);
    const z = await scaleOf(page, "seed-1", 120);
    const box = await shapeBoxById(page, "seed-1");
    // The south-east handle sits on the corner. The right edge ends 3 short of Card B's left edge (360).
    await page.mouse.move(box.x + box.width, box.y + box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 157 * z, box.y + box.height, { steps: 8 });
    const guide = canvas.locator("[data-guide]");
    await expect(guide).toHaveCount(1);
    await expect(guide).toHaveAttribute("data-guide", "x");
    await expect(field(page, "Width")).toHaveValue("280");
    await page.mouse.up();
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await expect(field(page, "Width")).toHaveValue("280");
    // The fixed edges stay where they were.
    await expect(field(page, "X position")).toHaveValue("80");
    await expect(field(page, "Y position")).toHaveValue("80");
    await expect(field(page, "Height")).toHaveValue("80");
  });

  test("in Slides view nothing snaps, and a slide does not move", async ({ page }) => {
    // Stored x values that would line up in Freeform: the first frame ends 3 short of the second. A slide's place is its order, so the drag moves nothing.
    const canvas = await open(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
        { kind: "frame", x: 700, y: 0, w: 640, h: 360, text: "", slide: true },
      ],
      { mode: "slides", slide: /Slide 1\b/ },
    );
    const z = await scaleOf(page, "seed-1", 640);
    const start = await shapeBoxById(page, "seed-1");
    const from = centre(start);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 697 * z, from.y, { steps: 8 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await page.mouse.up();
    await expect(field(page, "X position")).toHaveValue("0");
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    expect((await shapeBoxById(page, "seed-1")).x).toBeCloseTo(start.x, 0);
  });

  test("a rotated shape does not snap on resize", async ({ page }) => {
    const canvas = await open(page, [
      { x: 80, y: 80, w: 120, h: 80, rotation: 90, text: "Card A" },
      // Where a rotated box would snap if it were treated as unrotated: its right edge would be 240.
      { x: 243, y: 300, w: 100, h: 60, text: "Card B" },
    ]);
    const z = await scaleOf(page, "seed-2", 100);
    const box = await shapeBoxById(page, "seed-1");
    const c = centre(box);
    // The south-east corner of a box turned 90 degrees is at (-h/2, +w/2) from the center.
    const handle = { x: c.x - 40 * z, y: c.y + 60 * z };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x, handle.y + 40 * z, { steps: 8 });
    await expect(canvas.locator("[data-guide]")).toHaveCount(0);
    await expect(field(page, "Width")).toHaveValue("160");
    await page.mouse.up();
    await expect(field(page, "Width")).toHaveValue("160");
  });
});

test.describe("Align", () => {
  // Three cards at different x and y, so only an align can make their edges agree.
  const cards: Partial<Shape>[] = [
    { x: 80, y: 80, w: 120, h: 80, text: "Card A" },
    { x: 360, y: 120, w: 140, h: 60, text: "Card B" },
    { x: 220, y: 300, w: 100, h: 90, text: "Card C" },
  ];
  const ids = ["seed-1", "seed-2", "seed-3"];
  const ALIGN_NAMES = ["Align left", "Align horizontal centers", "Align right", "Align top", "Align vertical centers", "Align bottom"];
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const alignGroup = (page: Page) => inspector(page).getByRole("group", { name: "Align" });
  const alignButton = (page: Page, name: string) => alignGroup(page).getByRole("button", { name, exact: true });
  const selectedOf = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator('[data-selected="true"]');

  async function open(page: Page, shapes: Partial<Shape>[] = cards, opts: { mode?: "freeform" | "slides" } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  /** A marquee that takes all three cards, in screen pixels. */
  async function marqueeAll(page: Page) {
    const boxes = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    const from = { x: Math.min(...boxes.map((box) => box.x)) - 20, y: Math.min(...boxes.map((box) => box.y)) - 20 };
    const to = { x: Math.max(...boxes.map((box) => box.x + box.width)) + 20, y: Math.max(...boxes.map((box) => box.y + box.height)) + 20 };
    await dragBy(page, from, to);
  }
  const lefts = async (page: Page) => Promise.all(ids.map(async (id) => (await shapeBoxById(page, id)).x));

  test("marquee three shapes, Cmd+G, Cmd+D, align left: two groups with equal left edges", async ({ page }) => {
    const canvas = await open(page);
    await marqueeAll(page);
    await expect(selectedOf(canvas)).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+g");
    await expect(selectedOf(canvas).locator("[data-shape-id]")).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+d");
    // The copy is the whole selection now: one group, which holds three new cards.
    const groups = canvas.locator("[data-shape-id]").filter({ has: page.locator("[data-shape-id]") });
    await expect(groups).toHaveCount(2);
    await expect(selectedOf(canvas)).toHaveCount(1);
    const before = await Promise.all([groups.nth(0).boundingBox(), groups.nth(1).boundingBox()]);
    expect(before[0] && before[1] && Math.abs(before[0].x - before[1].x)).toBeGreaterThan(5);
    // Add the other group: Shift-click its row in Layers (the pressed row is the copy).
    await page.getByRole("tab", { name: "Layers" }).click();
    const rows = page.getByRole("button", { name: "Layer Group", exact: true });
    await expect(rows).toHaveCount(2);
    const original = page.locator('button[aria-label="Layer Group"][aria-pressed="false"]');
    await original.click({ modifiers: ["Shift"] });
    await expect(selectedOf(canvas).filter({ has: page.locator("[data-shape-id]") })).toHaveCount(2);
    await expect(inspector(page).getByText("2 objects selected", { exact: true })).toBeVisible();
    await alignButton(page, "Align left").click();
    await expect.poll(async () => {
      const [a, b] = await Promise.all([groups.nth(0).boundingBox(), groups.nth(1).boundingBox()]);
      return a && b ? Math.abs(a.x - b.x) : 99;
    }).toBeLessThanOrEqual(0.5);
    const [a, b] = await Promise.all([groups.nth(0).boundingBox(), groups.nth(1).boundingBox()]);
    if (!a || !b) throw new Error("No group boxes");
    // Only x changed: the groups keep their sizes and their tops.
    expect(Math.abs(a.y - (before[0]?.y ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.y - (before[1]?.y ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(a.width - (before[0]?.width ?? 0))).toBeLessThanOrEqual(0.5);
  });

  test("six align buttons at two objects and none at one", async ({ page }) => {
    const canvas = await open(page);
    // One object is selected on load: its fields show and there is no Align group.
    await expect(selectedOf(canvas)).toHaveCount(1);
    await expect(alignGroup(page)).toHaveCount(0);
    await expect(inspector(page).getByLabel("Width")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+a");
    await expect(selectedOf(canvas)).toHaveCount(3);
    await expect(inspector(page).getByText("3 objects selected", { exact: true })).toBeVisible();
    await expect(inspector(page).getByText("Edit one object to see its fields.", { exact: true })).toBeVisible();
    await expect(inspector(page).getByLabel("Width")).toHaveCount(0);
    await expect(alignGroup(page).getByRole("button")).toHaveText(ALIGN_NAMES.map(() => ""));
    await expect(alignGroup(page).getByRole("button")).toHaveCount(6);
    for (const name of ALIGN_NAMES) {
      await expect(alignButton(page, name)).toBeEnabled();
      await expect(alignButton(page, name)).toHaveAttribute("title", name);
      const box = await alignButton(page, name).boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    }
    // Back to one object: the buttons go.
    await page.getByRole("region", { name: "Canvas" }).locator('[data-shape-id="seed-2"]').click();
    await expect(selectedOf(canvas)).toHaveCount(1);
    await expect(alignGroup(page)).toHaveCount(0);
  });

  test("one undo step per align", async ({ page }) => {
    const canvas = await open(page);
    const start = await lefts(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(selectedOf(canvas)).toHaveCount(3);
    await alignButton(page, "Align left").click();
    await expect.poll(() => lefts(page).then((xs) => Math.max(...xs) - Math.min(...xs))).toBeLessThanOrEqual(0.5);
    const aligned = await lefts(page);
    const tops = await Promise.all(ids.map(async (id) => (await shapeBoxById(page, id)).y));
    await alignButton(page, "Align top").click();
    await expect.poll(async () => {
      const tops = await Promise.all(ids.map(async (id) => (await shapeBoxById(page, id)).y));
      return Math.max(...tops) - Math.min(...tops);
    }).toBeLessThanOrEqual(0.5);
    // Each align is one step: the first Undo takes back the top, the second the left.
    await history(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await shapeBoxById(page, "seed-3")).y).toBeGreaterThan(tops[2] - 0.5);
    expect(await lefts(page)).toEqual(aligned);
    await history(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => lefts(page)).toEqual(start);
    await history(page).getByRole("button", { name: "Redo" }).click();
    await expect.poll(() => lefts(page).then((xs) => Math.max(...xs) - Math.min(...xs))).toBeLessThanOrEqual(0.5);
  });

  test("editing X moves every selected shape by the same difference", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(selectedOf(canvas)).toHaveCount(3);
    const x = inspector(page).getByLabel("X position");
    const y = inspector(page).getByLabel("Y position");
    // The selection's box starts at the leftmost and topmost shape.
    await expect(x).toHaveValue("80");
    await expect(y).toHaveValue("80");
    const before = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    const scale = before[0].width / 120;
    await x.fill("180");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x).toBeGreaterThan(before[0].x + 50);
    const after = await Promise.all(ids.map((id) => shapeBoxById(page, id)));
    after.forEach((box, index) => {
      expect(Math.abs(box.x - before[index].x - 100 * scale)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.y - before[index].y)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.width - before[index].width)).toBeLessThanOrEqual(0.5);
    });
    await expect(x).toHaveValue("180");
    // Typing a number is one step: one Undo puts all three back.
    await y.fill("30");
    await expect(y).toHaveValue("30");
    await history(page).getByRole("button", { name: "Undo" }).click();
    await expect(y).toHaveValue("80");
    await expect(x).toHaveValue("180");
    await history(page).getByRole("button", { name: "Undo" }).click();
    await expect(x).toHaveValue("80");
    await expect.poll(async () => (await shapeBoxById(page, "seed-2")).x).toBeCloseTo(before[1].x, 0);
  });

  test("in Slides view the align buttons are disabled with the note", async ({ page }) => {
    const canvas = await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(selectedOf(canvas)).toHaveCount(3);
    await expect(alignButton(page, "Align left")).toBeEnabled();
    await page.getByRole("button", { name: "slides" }).click();
    await expect(page.getByRole("button", { name: "slides" })).toHaveAttribute("aria-pressed", "true");
    const note = "Switch to Freeform to select several, snap, align or group.";
    await expect(inspector(page).getByText(note, { exact: true })).toBeVisible();
    for (const name of ALIGN_NAMES) await expect(alignButton(page, name)).toBeDisabled();
    await expect(inspector(page).getByLabel("X position")).toBeDisabled();
    await expect(inspector(page).getByLabel("Y position")).toBeDisabled();
    // Back in Freeform the note goes and the buttons work.
    await page.getByRole("button", { name: "freeform" }).click();
    await expect(inspector(page).getByText(note, { exact: true })).toHaveCount(0);
    await expect(alignButton(page, "Align left")).toBeEnabled();
  });

  test("a locked card stays while the others align to it", async ({ page }) => {
    const canvas = await open(page, [
      { kind: "text", x: 80, y: 80, w: 120, h: 80, text: "Card A", locked: true },
      { kind: "text", x: 360, y: 120, w: 140, h: 60, text: "Card B" },
    ]);
    // Select all skips locked cards, so pick both from Layers, by name (the list is topmost first).
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Layer Card A", exact: true }).click();
    await page.getByRole("button", { name: "Layer Card B", exact: true }).click({ modifiers: ["Shift"] });
    await expect(selectedOf(canvas)).toHaveCount(2);
    const a = await shapeBoxById(page, "seed-1");
    await alignButton(page, "Align left").click();
    await expect.poll(async () => (await shapeBoxById(page, "seed-2")).x).toBeCloseTo(a.x, 0);
    expect((await shapeBoxById(page, "seed-1")).x).toBeCloseTo(a.x, 0);
  });
});

test.describe("Layers", () => {
  const rows: Partial<Shape>[] = [
    { kind: "text", x: 80, y: 80, w: 160, h: 80, text: "Card A" },
    { kind: "text", x: 360, y: 80, w: 160, h: 80, text: "Card B" },
    { kind: "text", x: 80, y: 260, w: 160, h: 80, text: "Card C" },
  ];
  const grouped: Partial<Shape>[] = [
    { kind: "group", x: 80, y: 80, w: 300, h: 100, text: "" },
    { kind: "text", parentId: "seed-1", x: 0, y: 0, w: 140, h: 100, text: "Kid A" },
    { kind: "text", parentId: "seed-1", x: 160, y: 0, w: 140, h: 100, text: "Kid B" },
    { kind: "text", x: 80, y: 300, w: 160, h: 80, text: "Loose" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = rows) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    await page.getByRole("tab", { name: "Layers" }).click();
    return { boardId, canvas };
  }
  const select = (page: Page, name: string) => page.getByRole("button", { name: `Layer ${name}`, exact: true });
  const lock = (page: Page, name: string) => page.getByRole("button", { name: `Lock ${name}`, exact: true });
  const hide = (page: Page, name: string) => page.getByRole("button", { name: `Hide ${name}`, exact: true });
  const order = (page: Page) => page.getByRole("button", { name: /^Layer / }).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));

  test("lock and hide buttons are reached by Tab and named after the layer", async ({ page }) => {
    await open(page);
    await select(page, "Card C").focus();
    await page.keyboard.press("Tab");
    await expect(lock(page, "Card C")).toBeFocused();
    await expect(lock(page, "Card C")).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Tab");
    await expect(hide(page, "Card C")).toBeFocused();
    await expect(hide(page, "Card C")).toHaveAttribute("aria-pressed", "false");
    // Focus shows the pair; the other rows keep theirs out of sight until hover, focus or a pressed state.
    const opacityOf = (name: string) => lock(page, name).evaluate((node) => getComputedStyle(node).opacity);
    expect(await opacityOf("Card C")).toBe("1");
    expect(await opacityOf("Card A")).toBe("0");
    await page.keyboard.press("Enter");
    await expect(hide(page, "Card C")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Tab");
    await expect(select(page, "Card B")).toBeFocused();
    expect(await hide(page, "Card C").evaluate((node) => getComputedStyle(node).opacity)).toBe("1");
    // Every control is at least 24 by 24.
    for (const control of [select(page, "Card C"), lock(page, "Card C"), hide(page, "Card C")]) {
      const box = await control.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(24);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    }
    // Hovering a row shows its pair.
    await select(page, "Card A").hover();
    await expect.poll(() => opacityOf("Card A")).toBe("1");
  });

  test("Shift+Enter on a row toggles it in the selection", async ({ page }) => {
    const { canvas } = await open(page);
    await select(page, "Card A").focus();
    await page.keyboard.press("Enter");
    await select(page, "Card B").focus();
    await page.keyboard.press("Shift+Enter");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(2);
    await page.keyboard.press("Shift+Enter");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await expect(select(page, "Card A")).toHaveAttribute("aria-pressed", "true");
  });

  test("a locked layer's row selects it but canvas clicks do not", async ({ page }) => {
    const { canvas } = await open(page);
    await lock(page, "Card A").click();
    await expect(lock(page, "Card A")).toHaveAttribute("aria-pressed", "true");
    const a = canvas.locator('[data-shape-id="seed-1"]');
    const b = canvas.locator('[data-shape-id="seed-2"]');
    await b.click({ position: { x: 20, y: 20 } });
    await expect(b).toHaveAttribute("data-selected", "true");
    await a.click({ position: { x: 20, y: 20 } });
    await expect(a).not.toHaveAttribute("data-selected", "true");
    await expect(b).toHaveAttribute("data-selected", "true");
    // The row still selects it, so it can be unlocked there.
    await select(page, "Card A").click();
    await expect(a).toHaveAttribute("data-selected", "true");
    await expect(select(page, "Card A")).toHaveAttribute("aria-pressed", "true");
    await lock(page, "Card A").click();
    await expect(lock(page, "Card A")).toHaveAttribute("aria-pressed", "false");
    // One step each: Undo puts the lock back.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(lock(page, "Card A")).toHaveAttribute("aria-pressed", "true");
  });

  test("a hidden layer disappears from the canvas and is dimmed in the list", async ({ page }) => {
    const { canvas } = await open(page);
    const nameColor = (name: string) => select(page, name).locator("span.truncate").evaluate((node) => getComputedStyle(node).color);
    const visible = await nameColor("Card B");
    await hide(page, "Card B").click();
    await expect(hide(page, "Card B")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveCount(0);
    expect(await nameColor("Card B")).not.toBe(visible);
    expect(await nameColor("Card A")).toBe(visible);
    // The row stays, and it still selects the shape so it can be shown again.
    await select(page, "Card B").click();
    await expect(select(page, "Card B")).toHaveAttribute("aria-pressed", "true");
    await hide(page, "Card B").click();
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toBeVisible();
    await expect(hide(page, "Card B")).toHaveAttribute("aria-pressed", "false");
    expect(await nameColor("Card B")).toBe(visible);
  });

  test("a row inside a group selects that child, and a locked group shows its children as locked", async ({ page }) => {
    const { canvas } = await open(page, grouped);
    await select(page, "Kid B").click();
    await expect(canvas.locator('[data-shape-id="seed-3"]')).toHaveAttribute("data-selected", "true");
    await expect(canvas.locator('[data-selected="true"]')).toHaveCount(1);
    await lock(page, "Group").click();
    for (const kid of ["Kid A", "Kid B"]) {
      const button = lock(page, kid);
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toHaveAttribute("title", "Locked by its group. Unlock the group first.");
    }
    // Pressing it does nothing: no history step and the group stays locked.
    await lock(page, "Kid A").click({ force: true });
    await expect(lock(page, "Group")).toHaveAttribute("aria-pressed", "true");
    await lock(page, "Group").click();
    await expect(lock(page, "Kid A")).toHaveAttribute("aria-pressed", "false");
    await expect(lock(page, "Kid A")).not.toHaveAttribute("aria-disabled", "true");
  });

  test("the list is topmost first", async ({ page }) => {
    const { canvas } = await open(page);
    expect(await order(page)).toEqual(["Layer Card C", "Layer Card B", "Layer Card A"]);
    const stack = () => canvas.locator("[data-shape-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape-id")));
    expect(await stack()).toEqual(["seed-1", "seed-2", "seed-3"]);
    // Bring to front by chord and from the menu: the row moves to the top.
    await canvas.locator('[data-shape-id="seed-1"]').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press("ControlOrMeta+Alt+]");
    expect(await stack()).toEqual(["seed-2", "seed-3", "seed-1"]);
    expect(await order(page)).toEqual(["Layer Card A", "Layer Card C", "Layer Card B"]);
    await canvas.locator('[data-shape-id="seed-2"]').click({ position: { x: 20, y: 20 } });
    await canvas.locator('[data-shape-id="seed-2"]').click({ button: "right", position: { x: 20, y: 20 } });
    await page.getByRole("menu", { name: "Canvas menu" }).getByRole("menuitem", { name: /^Bring to front/ }).click();
    expect(await order(page)).toEqual(["Layer Card B", "Layer Card A", "Layer Card C"]);
  });

  test("children of a group are listed topmost first too", async ({ page }) => {
    await open(page, grouped);
    expect(await order(page)).toEqual(["Layer Loose", "Layer Group", "Layer Kid B", "Layer Kid A"]);
  });

  test("lock and hide survive autosave and reload", async ({ page }) => {
    await page.clock.install();
    await login(page, "faculty");
    const boardId = await seedBoard(page, rows);
    const puts = watchPuts(page);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByLabel("X position")).toBeVisible();
    await settle(page);
    await page.clock.pauseAt(new Date(Date.now() + 5_000));
    await page.getByRole("tab", { name: "Layers" }).click();
    await lock(page, "Card A").click();
    await hide(page, "Card B").click();
    await settle(page);
    await page.clock.runFor(999);
    expect(puts).toHaveLength(0);
    const sent = page.waitForResponse(isBoardPut);
    await page.clock.runFor(1);
    await sent;
    expect(puts).toHaveLength(1);
    const read = await readBoard(page, boardId);
    expect(read.shapes.find((shape) => shape.id === "seed-1")?.locked).toBe(true);
    expect(read.shapes.find((shape) => shape.id === "seed-2")?.hidden).toBe(true);
    await page.clock.resume();
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await page.getByRole("tab", { name: "Layers" }).click();
    await expect(lock(page, "Card A")).toHaveAttribute("aria-pressed", "true");
    await expect(hide(page, "Card B")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Canvas" }).locator('[data-shape-id="seed-2"]')).toHaveCount(0);
  });

  test("axe finds nothing serious with the Layers tab open", async ({ page }) => {
    await open(page, [...grouped, { kind: "text", x: 360, y: 300, w: 160, h: 80, text: "Gone", hidden: true }, { kind: "text", x: 360, y: 400, w: 160, h: 80, text: "Fixed", locked: true }]);
    await lock(page, "Group").click();
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "layers-tab" });
  });
});

test.describe("Keyboard and help", () => {
  const cards: Partial<Shape>[] = [
    { kind: "text", x: 80, y: 80, w: 160, h: 80, text: "Card A" },
    { kind: "text", x: 360, y: 80, w: 160, h: 80, text: "Card B" },
    { kind: "text", x: 80, y: 260, w: 160, h: 80, text: "Card C" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = cards) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }
  const sheet = (page: Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });
  const live = (page: Page) => page.locator("[data-space-announcer]");
  const layer = (page: Page, name: string) => page.getByRole("button", { name: `Layer ${name}`, exact: true });
  const selected = (canvas: ReturnType<Page["getByRole"]>) => canvas.locator('[data-selected="true"]');

  test("? lists every shortcut in the table", async ({ page }) => {
    await open(page);
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toBeVisible();
    // Non-modal: nothing else is made inert, so the canvas stays usable.
    await expect(sheet(page)).not.toHaveAttribute("aria-modal", /.*/);
    await expect(sheet(page).locator("[data-shortcut]")).toHaveCount(shortcuts.length);
    expect(await sheet(page).locator("[data-shortcut] dt").allTextContents()).toEqual(shortcuts.map((row) => row.label));
    const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
    expect(await sheet(page).locator("[data-shortcut] dd").allTextContents()).toEqual(shortcuts.map((row) => formatKeys(row.keys, mac)));
    // Grouped like the table.
    for (const name of ["Tools", "Camera", "Edit", "View"]) await expect(sheet(page).getByRole("heading", { name, exact: true })).toBeVisible();
    // The ? row itself is listed.
    await expect(sheet(page).locator('[data-shortcut="shortcuts"]')).toHaveCount(1);
  });

  test("the empty inspector says where the shortcuts are", async ({ page }) => {
    const canvas = await open(page);
    // A shape is selected on load, so the hint waits for an empty selection.
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Press ? for all shortcuts.")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(selected(canvas)).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Press ? for all shortcuts.")).toBeVisible();
  });

  test("selection changes are announced", async ({ page }) => {
    const canvas = await open(page);
    const region = live(page);
    await expect(region).toHaveAttribute("aria-live", "polite");
    // Nothing is said for the selection a board opens with.
    await expect(selected(canvas)).toHaveCount(1);
    await expect(region).toHaveText("");
    await canvas.locator('[data-shape-id="seed-2"]').click({ modifiers: ["Shift"], position: { x: 20, y: 20 } });
    await expect(region).toHaveText("2 objects selected");
    await page.keyboard.press("Escape");
    await expect(region).toHaveText("Nothing selected");
    await canvas.locator('[data-shape-id="seed-3"]').click({ position: { x: 20, y: 20 } });
    await expect(region).toHaveText("1 object selected");
  });

  test("Enter selects a focused shape, Shift+Enter adds, Enter on selected text edits it", async ({ page }) => {
    const canvas = await open(page);
    const shape = (id: string) => canvas.locator(`[data-shape-id="${id}"]`);
    await shape("seed-2").focus();
    await page.keyboard.press("Enter");
    await expect(shape("seed-2")).toHaveAttribute("data-selected", "true");
    await expect(selected(canvas)).toHaveCount(1);
    await shape("seed-3").focus();
    await page.keyboard.press("Shift+Enter");
    await expect(selected(canvas)).toHaveCount(2);
    await expect(shape("seed-3")).toHaveAttribute("data-selected", "true");
    // Enter on a shape that is not selected selects it alone; a second Enter edits the text.
    await shape("seed-1").focus();
    await page.keyboard.press("Enter");
    await expect(selected(canvas)).toHaveCount(1);
    await expect(shape("seed-1")).toHaveAttribute("data-selected", "true");
    await expect(canvas.getByRole("textbox", { name: /^Edit / })).toHaveCount(0);
    await page.keyboard.press("Enter");
    // The box is named after its text, so it is found by the prefix.
    const editor = canvas.getByRole("textbox", { name: /^Edit / });
    await expect(editor).toBeFocused();
    await page.keyboard.type("!");
    await expect(editor).toHaveValue("!Card A");
    // Escape ends the edit and focus is back on the shape.
    await page.keyboard.press("Escape");
    await expect(canvas.getByRole("textbox", { name: /^Edit / })).toHaveCount(0);
    await expect(shape("seed-1")).toBeFocused();
    await expect(shape("seed-1")).toHaveText("!Card A");
  });

  test("an armed tool places a shape with Enter, at the center of the view, and hands back Move", async ({ page }) => {
    const canvas = await open(page);
    await canvas.focus();
    await page.keyboard.press("r");
    await expect(canvas).toHaveAttribute("data-tool", "rect");
    await page.keyboard.press("Enter");
    await expect(canvas).toHaveAttribute("data-tool", "select");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
    const made = selected(canvas);
    await expect(made).toHaveCount(1);
    const [stage, box] = await Promise.all([canvas.boundingBox(), made.boundingBox()]);
    if (!stage || !box) throw new Error("No boxes");
    expect(Math.abs(box.x + box.width / 2 - (stage.x + stage.width / 2))).toBeLessThan(2);
    expect(Math.abs(box.y + box.height / 2 - (stage.y + stage.height / 2))).toBeLessThan(2);
    // With Move armed, Enter on the canvas places nothing.
    await canvas.focus();
    await page.keyboard.press("Enter");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
    // Text too, and it is one undo step.
    await page.keyboard.press("t");
    await page.keyboard.press("Enter");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(5);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
  });

  test("Enter with a tool armed and a shape focused places the shape and keeps the new one selected", async ({ page }) => {
    const canvas = await open(page);
    await canvas.locator('[data-shape-id="seed-2"]').focus();
    await page.keyboard.press("r");
    await page.keyboard.press("Enter");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
    await expect(selected(canvas)).toHaveCount(1);
    await expect(canvas.locator('[data-shape-id="seed-2"]')).not.toHaveAttribute("data-selected", "true");
  });

  test("Enter on a toolbar button does not place a shape", async ({ page }) => {
    const canvas = await open(page);
    await canvas.focus();
    await page.keyboard.press("r");
    await canvas.getByRole("group", { name: "History and zoom" }).getByRole("button", { name: "Zoom in" }).focus();
    await page.keyboard.press("Enter");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(3);
    await expect(canvas).toHaveAttribute("data-tool", "rect");
  });

  test("Esc and ? close the sheet and focus goes back", async ({ page }) => {
    const canvas = await open(page);
    const shape = canvas.locator('[data-shape-id="seed-2"]');
    await shape.focus();
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Close" })).toBeFocused();
    // Esc closes the sheet and does not also clear the selection.
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(shape).toBeFocused();
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toHaveCount(0);
    await expect(shape).toBeFocused();
    // The close button works too.
    await page.keyboard.press("Shift+Slash");
    await sheet(page).getByRole("button", { name: "Close" }).press("Enter");
    await expect(sheet(page)).toHaveCount(0);
    await expect(shape).toBeFocused();
  });

  test("? does nothing while typing and nothing on a phone", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Board title" }).focus();
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 });
    // The pane tabs appear in the same render that turns the phone gate on. Press the key only after it.
    await expect(page.getByRole("button", { name: "canvas", exact: true })).toBeVisible();
    await settle(page);
    await page.getByRole("textbox", { name: "Board title" }).blur();
    await page.keyboard.press("Shift+Slash");
    await settle(page);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("axe finds nothing serious with the sheet and a menu open", async ({ page }) => {
    const canvas = await open(page);
    await canvas.locator('[data-shape-id="seed-2"]').focus();
    await page.keyboard.press("Shift+Slash");
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu", { name: "Canvas menu" })).toBeVisible();
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "shortcuts-and-menu" });
  });

  test("arrow keys nudge every selected root and skip the locked one", async ({ page }) => {
    const canvas = await open(page, [...cards.slice(0, 2), { ...cards[2], locked: true }]);
    await page.getByRole("tab", { name: "Layers" }).focus();
    await page.keyboard.press("Enter");
    await layer(page, "Card A").focus();
    await page.keyboard.press("Enter");
    await layer(page, "Card B").focus();
    await page.keyboard.press("Shift+Enter");
    await layer(page, "Card C").focus();
    await page.keyboard.press("Shift+Enter");
    await expect(selected(canvas)).toHaveCount(3);
    const before = await Promise.all(["seed-1", "seed-2", "seed-3"].map((id) => shapeBoxById(page, id)));
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x - before[0].x).toBeGreaterThan(5);
    const after = await Promise.all(["seed-1", "seed-2", "seed-3"].map((id) => shapeBoxById(page, id)));
    expect(after[1].x - before[1].x).toBeCloseTo(after[0].x - before[0].x, 1);
    expect(after[2].x).toBeCloseTo(before[2].x, 1);
  });

  test("the whole editing path works with the keyboard alone", async ({ page }) => {
    const canvas = await open(page);
    const box = (id: string) => shapeBoxById(page, id);
    // From here on: keys and focus only.
    await page.getByRole("tab", { name: "Layers" }).focus();
    await page.keyboard.press("Enter");
    // Select two from Layers.
    await layer(page, "Card A").focus();
    await page.keyboard.press("Enter");
    await layer(page, "Card B").focus();
    await page.keyboard.press("Shift+Enter");
    await expect(selected(canvas)).toHaveCount(2);
    await expect(page.getByText("2 objects selected", { exact: true }).first()).toBeVisible();
    // Group, then duplicate the group.
    await page.keyboard.press("ControlOrMeta+g");
    await expect(layer(page, "Group")).toHaveCount(1);
    await page.keyboard.press("ControlOrMeta+d");
    await expect(layer(page, "Group")).toHaveCount(2);
    await expect(selected(canvas)).toHaveCount(1);
    // Add Card C to the selection from Layers, so there are two objects to align.
    await layer(page, "Card C").focus();
    await page.keyboard.press("Shift+Enter");
    await expect(selected(canvas)).toHaveCount(2);
    const centers = async () => {
      const boxes = await Promise.all((await selected(canvas).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape-id") ?? ""))).map((id) => box(id)));
      return boxes.map((item) => item.x + item.width / 2);
    };
    const apart = await centers();
    expect(Math.abs(apart[0] - apart[1])).toBeGreaterThan(20);
    // Tab inside the inspector's align row, then Enter on "Align horizontal centers".
    const align = page.getByRole("group", { name: "Align" });
    await align.getByRole("button", { name: "Align left" }).focus();
    await page.keyboard.press("Tab");
    await expect(align.getByRole("button", { name: "Align horizontal centers" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(async () => {
      const now = await centers();
      return Math.abs(now[0] - now[1]) < 1;
    }).toBe(true);
    // Shift+F10 opens the menu on the selection; Lock by keyboard.
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /^Lock/ }).focus();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Lock Card C", exact: true })).toHaveAttribute("aria-pressed", "true");
    // Undo takes the lock back.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.getByRole("button", { name: "Lock Card C", exact: true })).toHaveAttribute("aria-pressed", "false");
    // Save by keyboard: Save edits goes quiet once the version is recorded.
    const saveEdits = page.getByRole("button", { name: "Save edits" });
    await expect(saveEdits).toBeEnabled();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(saveEdits).toBeDisabled();
    // A change after the save, then Discard by keyboard puts the saved version back.
    const startX = (await centers())[0];
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(async () => (await centers())[0] - startX).toBeGreaterThan(5);
    await expect(saveEdits).toBeEnabled();
    await page.getByRole("button", { name: "Discard" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Edits discarded")).toBeVisible();
    await expect.poll(async () => Math.abs((await centers())[0] - startX)).toBeLessThan(1);
    await expect(saveEdits).toBeDisabled();
  });
});

test.describe("Fix wave: board title and log", () => {
  test("a whitespace-only title is replaced by a default, so the board still saves", async ({ page }) => {
    await login(page, "faculty");
    const made = await page.request.post("/api/harness/boards", { data: { title: "     ", prompt: "A short lesson." } });
    expect(made.ok()).toBeTruthy();
    const { boardId } = (await made.json()) as { boardId: string };
    const board = await readBoard(page, boardId);
    expect(board.title).toBe("Untitled board");
    // The client PUTs the title it holds; a blank one would be a 400 on every save.
    const put = await page.request.put(`/api/harness/boards/${boardId}`, { data: { title: board.title, mode: board.mode, shapes: board.shapes, log: board.log } });
    expect(put.ok()).toBeTruthy();
  });

  test("the home form trims the prompt into the title", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space");
    await page.getByRole("textbox", { name: "What should the board hold?" }).fill(`${" ".repeat(48)}Fractions`);
    await page.getByRole("button", { name: "Make a board" }).click();
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue("Fractions");
  });

  test("the log holds more than 1000 entries, and has a limit", async ({ page }) => {
    await login(page, "faculty");
    const made = await page.request.post("/api/harness/boards", { data: { title: "Log board", prompt: "A short lesson." } });
    const { boardId } = (await made.json()) as { boardId: string };
    const entries = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `log-${index}`, kind: "note", text: "Note" }));
    expect((await page.request.put(`/api/harness/boards/${boardId}`, { data: { log: entries(1500) } })).ok()).toBeTruthy();
    expect((await page.request.put(`/api/harness/boards/${boardId}`, { data: { log: entries(5001) } })).status()).toBe(400);
  });

  test("Undo while the title field has focus shows the earlier title", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, cards.slice(0, 2));
    await page.goto(`/space/${boardId}`);
    const title = page.getByRole("textbox", { name: "Board title" });
    await expect(title).toHaveValue("Test board");
    await title.fill("Renamed");
    await expect(title).toBeFocused();
    // `click()` from script does not move focus, so the field keeps it while the store steps back.
    await history(page).getByRole("button", { name: "Undo" }).evaluate((button) => (button as HTMLButtonElement).click());
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("Test board");
    await history(page).getByRole("button", { name: "Redo" }).evaluate((button) => (button as HTMLButtonElement).click());
    await expect(title).toHaveValue("Renamed");
  });

  test("a blank title still shows while the teacher types it", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, cards.slice(0, 2));
    await page.goto(`/space/${boardId}`);
    const title = page.getByRole("textbox", { name: "Board title" });
    await title.fill("");
    await expect(title).toHaveValue("");
    await title.blur();
    await expect(title).toHaveValue("Test board");
  });
});

test.describe("Fix wave: gestures", () => {
  const two: Partial<Shape>[] = [
    { x: 200, y: 160, w: 160, h: 100, text: "Card A" },
    { x: 520, y: 160, w: 160, h: 100, text: "Card B" },
  ];

  /** How many elements hold pointer capture for the mouse (pointer id 1) right now. */
  const captures = (page: Page) => page.evaluate(() => [...document.querySelectorAll("*")].filter((node) => node.hasPointerCapture(1)).length);

  async function open(page: Page, shapes: Partial<Shape>[] = two, opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    return canvas;
  }

  test("moving a shape holds pointer capture until the release", async ({ page }) => {
    await open(page);
    const box = await shapeBoxById(page, "seed-1");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 20, { steps: 6 });
    expect(await captures(page)).toBe(1);
    await page.mouse.up();
    expect(await captures(page)).toBe(0);
  });

  test("resizing and rotating hold pointer capture too", async ({ page }) => {
    const canvas = await open(page);
    const shape = canvas.locator('[data-shape-id="seed-1"]');
    // The south-east corner (the nw and se handles share a cursor).
    const grip = shape.locator("span.cursor-nwse-resize").last();
    const gripBox = await grip.boundingBox();
    if (!gripBox) throw new Error("No resize handle");
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + 40, gripBox.y + 30, { steps: 6 });
    expect(await captures(page)).toBe(1);
    await page.mouse.up();
    expect(await captures(page)).toBe(0);

    const turn = shape.locator("span.cursor-grab");
    const turnBox = await turn.boundingBox();
    if (!turnBox) throw new Error("No rotate handle");
    await page.mouse.move(turnBox.x + turnBox.width / 2, turnBox.y + turnBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(turnBox.x + 60, turnBox.y + 20, { steps: 6 });
    expect(await captures(page)).toBe(1);
    await page.mouse.up();
    expect(await captures(page)).toBe(0);
  });

  test("Shift-clicking empty canvas in Slides keeps the selection, a plain click clears it", async ({ page }) => {
    const canvas = await open(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "Slide one", slide: true },
        { kind: "frame", x: 700, y: 0, w: 640, h: 360, text: "Slide two", slide: true },
      ],
      { mode: "slides", slide: /Slide one/ },
    );
    const selected = canvas.locator('[data-selected="true"]');
    await expect(selected).toHaveCount(1);
    const stage = await canvas.boundingBox();
    if (!stage) throw new Error("No canvas box");
    // Below the slide, clear of the tool pill.
    const empty = { x: stage.x + 80, y: stage.y + stage.height - 130 };
    await page.keyboard.down("Shift");
    await page.mouse.click(empty.x, empty.y);
    await page.keyboard.up("Shift");
    await expect(selected).toHaveCount(1);
    await page.mouse.click(empty.x, empty.y);
    await expect(selected).toHaveCount(0);
  });
});

test.describe("Fix wave: layers, menus and hints", () => {
  const grouped: Partial<Shape>[] = [
    { kind: "group", x: 80, y: 80, w: 300, h: 100, text: "" },
    { kind: "text", parentId: "seed-1", x: 0, y: 0, w: 140, h: 100, text: "Kid A" },
    { kind: "text", parentId: "seed-1", x: 160, y: 0, w: 140, h: 100, text: "Kid B" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[], opts: { mode?: "freeform" | "slides"; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(page.getByRole("region", { name: "Canvas" }).locator('[data-shape-id="seed-1"]')).toBeVisible();
  }

  const look = (button: Locator) => button.evaluate((node) => ({ color: getComputedStyle(node).color, opacity: getComputedStyle(node).opacity }));

  test("an inherited lock or hide looks different from its own and says why to a screen reader", async ({ page }) => {
    await open(page, grouped);
    await page.getByRole("tab", { name: "Layers" }).click();
    const lock = (name: string) => page.getByRole("button", { name: `Lock ${name}`, exact: true });
    const hide = (name: string) => page.getByRole("button", { name: `Hide ${name}`, exact: true });
    await lock("Group").click();
    await expect(lock("Kid A")).toHaveAttribute("aria-disabled", "true");
    // Both are on. The one the shape holds itself is full strength; the one its group imposes is dimmer.
    const own = await look(lock("Group"));
    const inherited = await look(lock("Kid A"));
    expect(inherited).not.toEqual(own);
    expect(Number(inherited.opacity)).toBeLessThan(Number(own.opacity));
    // The reason is attached to the button, not only a pointer tooltip.
    const lockWhy = await lock("Kid A").getAttribute("aria-describedby");
    expect(lockWhy).toBeTruthy();
    await expect(page.locator(`[id="${lockWhy}"]`)).toHaveText("Locked by its group. Unlock the group first.");
    await expect(lock("Group")).not.toHaveAttribute("aria-describedby", /.+/);
    await lock("Group").click();
    await expect(lock("Kid A")).not.toHaveAttribute("aria-describedby", /.+/);

    await hide("Group").click();
    await expect(hide("Kid B")).toHaveAttribute("aria-disabled", "true");
    expect(await look(hide("Kid B"))).not.toEqual(await look(hide("Group")));
    const hideWhy = await hide("Kid B").getAttribute("aria-describedby");
    expect(hideWhy).toBeTruthy();
    await expect(page.locator(`[id="${hideWhy}"]`)).toHaveText("Hidden by its group. Show the group first.");
  });

  test("a disabled menu item names its reason through aria-describedby", async ({ page }) => {
    await open(page, [{ kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true }], { mode: "slides", slide: /Slide 1\b/ });
    const canvas = page.getByRole("region", { name: "Canvas" });
    await canvas.locator('[data-shape-id="seed-1"]').click({ button: "right", position: { x: 40, y: 40 } });
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu).toBeVisible();
    const group = menu.getByRole("menuitem", { name: /^Group/ });
    await expect(group).toHaveAttribute("aria-disabled", "true");
    const why = await group.getAttribute("aria-describedby");
    expect(why).toBeTruthy();
    await expect(page.locator(`[id="${why}"]`)).toHaveText("Switch to Freeform to select several, snap, align or group.");
    // An item with nothing to explain has no description.
    await expect(menu.getByRole("menuitem", { name: /^Copy/ })).not.toHaveAttribute("aria-describedby", /.+/);
  });
});

test.describe("Fix wave 2: keys, Slides, frames and hidden", () => {
  const rects: Partial<Shape>[] = [
    { kind: "text", x: 80, y: 80, w: 160, h: 80, text: "Card A" },
    { kind: "text", x: 360, y: 80, w: 160, h: 80, text: "Card B" },
  ];

  async function open(page: Page, shapes: Partial<Shape>[] = rects, opts: { mode?: "freeform" | "slides"; ready?: string; slide?: RegExp } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, opts);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    if (opts.slide) await openSlide(page, opts.slide);
    await expect(canvas.locator(`[data-shape-id="${opts.ready ?? "seed-1"}"]`)).toBeVisible();
    return { boardId, canvas };
  }
  const toast = (page: Page, text: string) => page.getByRole("status").getByText(text, { exact: true });
  const undo = (page: Page) => history(page).getByRole("button", { name: "Undo", exact: true });
  const layerRow = (page: Page, name: string) => page.getByRole("button", { name: `Layer ${name}`, exact: true });

  test("an arrow moves a child of a turned frame along the screen, and a held arrow is one undo step", async ({ page }) => {
    const { canvas } = await open(page, [
      { kind: "frame", x: 120, y: 80, w: 400, h: 300, rotation: 90, text: "" },
      { kind: "text", parentId: "seed-1", x: 20, y: 30, w: 140, h: 60, text: "Kid" },
    ]);
    await page.getByRole("tab", { name: "Layers" }).click();
    await layerRow(page, "Kid").click();
    await expect(canvas.locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    const first = await shapeBoxById(page, "seed-2");
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await shapeBoxById(page, "seed-2")).x - first.x).toBeGreaterThan(0.4);
    const moved = await shapeBoxById(page, "seed-2");
    expect(Math.abs(moved.y - first.y)).toBeLessThan(0.1);
    // Hold the key: thirty repeats, one step.
    await page.keyboard.down("ArrowDown");
    for (let repeat = 0; repeat < 29; repeat += 1) await page.keyboard.down("ArrowDown");
    await page.keyboard.up("ArrowDown");
    await expect.poll(async () => (await shapeBoxById(page, "seed-2")).y - moved.y).toBeGreaterThan(10);
    expect(Math.abs((await shapeBoxById(page, "seed-2")).x - moved.x)).toBeLessThan(0.1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => Math.abs((await shapeBoxById(page, "seed-2")).y - moved.y)).toBeLessThan(0.1);
    // The arrow before the held run is still there, as its own step.
    expect((await shapeBoxById(page, "seed-2")).x).toBeCloseTo(moved.x, 0);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => Math.abs((await shapeBoxById(page, "seed-2")).x - first.x)).toBeLessThan(0.1);
    await expect(undo(page)).toBeDisabled();
  });

  test("in Slides select all takes the frames, and Delete leaves the stored rectangle alone", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "rect", x: 0, y: 0, w: 120, h: 80, text: "" },
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
      ],
      { mode: "slides" },
    );
    await page.goto(`/space/${boardId}`);
    const grid = page.getByRole("listbox", { name: "Slides" });
    const chosen = () => grid.locator('[aria-selected="true"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-slide-id")));
    // The board opens on a slide, not on the rectangle it never shows.
    await expect.poll(chosen).toEqual(["seed-2"]);
    await page.keyboard.press("ControlOrMeta+a");
    await expect.poll(chosen).toEqual(["seed-2", "seed-3"]);
    await page.keyboard.press("Delete");
    await expect(page.getByRole("region", { name: "Canvas" }).getByText("No slides yet.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(async () => (await readBoard(page, boardId)).saved?.shapes.map((shape) => shape.id)).toEqual(["seed-1"]);
  });

  test("in Slides a stored rectangle ignores the arrows and its inspector fields wait for Freeform", async ({ page }) => {
    await open(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true },
        { kind: "rect", x: 10, y: 20, w: 120, h: 80, text: "" },
      ],
      { mode: "slides", slide: /Slide 1\b/ },
    );
    await page.getByRole("tab", { name: "Layers" }).click();
    await layerRow(page, "rect").click();
    // The open slide does not draw it, so the grid comes back.
    const grid = page.getByRole("listbox", { name: "Slides" });
    await expect(grid).toBeVisible();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByLabel("X position")).toBeDisabled();
    await expect(inspector.getByLabel("Y position")).toBeDisabled();
    await expect(inspector.getByLabel("Width")).toBeDisabled();
    await expect(inspector.getByText("Switch to Freeform to select several, snap, align or group.", { exact: true })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(toast(page, "Switch to Freeform to select several, snap, align or group.")).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await expect(inspector.getByLabel("X position")).toHaveValue("10");
    // The slide beside it takes its place from its order, so X is off there too, with its own reason.
    await layerRow(page, "Frame").click();
    await expect(inspector.getByLabel("X position")).toBeDisabled();
    await expect(inspector.getByText("A slide's place follows its order. Reorder slides in the grid.", { exact: true })).toBeVisible();
    await expect(grid.getByRole("option")).toHaveAttribute("aria-selected", "true");
  });

  test("a slide is not grouped, and not pasted into a group, and says why", async ({ page }) => {
    const { canvas } = await open(page, [
      { kind: "frame", x: 80, y: 240, w: 240, h: 140, text: "" },
      { kind: "rect", x: 400, y: 240, w: 120, h: 80, text: "" },
      { kind: "group", x: 80, y: 40, w: 220, h: 100, text: "" },
      { kind: "text", parentId: "seed-3", x: 0, y: 0, w: 100, h: 60, text: "Kid" },
    ]);
    await page.getByRole("tab", { name: "Layers" }).click();
    await layerRow(page, "Frame").click();
    await layerRow(page, "rect").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+g");
    await expect(toast(page, "Frames stay on the board's top level.")).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Layer Group$/ })).toHaveCount(1);
    // Copy the frame, select the child in the group, and paste: refused.
    await layerRow(page, "Frame").click();
    await page.keyboard.press("ControlOrMeta+c");
    await layerRow(page, "Kid").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(toast(page, "Frames stay on the board's top level.").first()).toBeVisible();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
    await expect(undo(page)).toBeDisabled();
    // At the top level the same paste works.
    await layerRow(page, "rect").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(5);
  });

  test("a held Cmd+V pastes once and a full board says so", async ({ page }) => {
    const { canvas } = await open(page);
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.down("ControlOrMeta");
    for (let repeat = 0; repeat < 8; repeat += 1) await page.keyboard.down("v");
    await page.keyboard.up("v");
    await page.keyboard.up("ControlOrMeta");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(3);
    await page.keyboard.down("ControlOrMeta");
    for (let repeat = 0; repeat < 8; repeat += 1) await page.keyboard.down("d");
    await page.keyboard.up("d");
    await page.keyboard.up("ControlOrMeta");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(4);
  });

  test("Duplicate and Paste stop at the board's shape limit with a note", async ({ page }) => {
    const crowd = Array.from({ length: 1999 }, (_, index): Partial<Shape> => ({ kind: "rect", x: (index % 50) * 20, y: Math.floor(index / 50) * 20, w: 16, h: 16, text: "" }));
    const { canvas } = await open(page, crowd);
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(1999);
    await page.keyboard.press("ControlOrMeta+d");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(2000);
    await page.keyboard.press("ControlOrMeta+d");
    await expect(toast(page, "Board is full.")).toBeVisible();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(2000);
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    await expect(toast(page, "Board is full.").first()).toBeVisible();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(2000);
  });

  test("edit keys and Save wait while a drag is held, and the drag records one step", async ({ page }) => {
    const { canvas } = await open(page);
    const saves = watchPuts(page);
    const a = await shapeBoxById(page, "seed-1");
    const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y, { steps: 6 });
    await page.keyboard.press("Delete");
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(2);
    await page.mouse.up();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(2);
    await expect.poll(async () => (await shapeBoxById(page, "seed-1")).x - a.x).toBeGreaterThan(40);
    expect(saves.filter((put) => put.checkpoint)).toEqual([]);
    // One step: a single Undo puts the card back, and the history is then empty.
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => Math.abs((await shapeBoxById(page, "seed-1")).x - a.x)).toBeLessThan(0.1);
    await expect(undo(page)).toBeDisabled();
  });

  test("a hidden layer can be selected but not deleted, nudged or duplicated, until it is shown", async ({ page }) => {
    const { canvas } = await open(page);
    await page.getByRole("tab", { name: "Layers" }).click();
    await page.getByRole("button", { name: "Hide Card A", exact: true }).click();
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toHaveCount(0);
    await layerRow(page, "Card A").click();
    await expect(layerRow(page, "Card A")).toHaveAttribute("aria-pressed", "true");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(inspector.getByLabel("X position")).toHaveValue("80");
    for (const chord of ["ArrowRight", "Shift+ArrowDown", "ControlOrMeta+d", "ControlOrMeta+x", "Delete"]) await page.keyboard.press(chord);
    await expect(page.getByRole("button", { name: /^Layer Card/ })).toHaveCount(2);
    await expect(inspector.getByLabel("X position")).toHaveValue("80");
    await expect(inspector.getByLabel("Y position")).toHaveValue("80");
    // Only the hide itself is in the history.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.getByRole("button", { name: "Hide Card A", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(undo(page)).toBeDisabled();
    // Shown again, the same Delete works.
    await layerRow(page, "Card A").click();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("button", { name: /^Layer Card/ })).toHaveCount(1);
  });

  test("Lock then Unlock from the inspector leaves no edit behind", async ({ page }) => {
    await open(page);
    await page.keyboard.press("ControlOrMeta+Shift+l");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await expect(badge(page)).toBeVisible();
    await inspector.getByRole("button", { name: "Unlock" }).click();
    await expect(inspector.getByRole("button", { name: "Unlock" })).toHaveCount(0);
    await expect(badge(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save edits", exact: true })).toBeDisabled();
  });
});

test.describe("Fix wave 2: menus, sign-out, limits and sync", () => {
  const cardsTwo: Partial<Shape>[] = [
    { kind: "text", x: 80, y: 80, w: 160, h: 80, text: "Card A" },
    { kind: "text", x: 360, y: 80, w: 160, h: 80, text: "Card B" },
  ];

  test("a menu whose items are all disabled still takes focus, so Esc closes it and not the board", async ({ page }) => {
    await login(page, "faculty");
    // An empty Slides board: Paste has nothing to paste and Select all has nothing to select.
    const boardId = await seedBoard(page, [], { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const canvas = page.getByRole("region", { name: "Canvas" });
    const box = await canvas.boundingBox();
    if (!box) throw new Error("No canvas box");
    await page.mouse.click(box.x + 200, box.y + 200, { button: "right" });
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^Paste/ })).toHaveAttribute("aria-disabled", "true");
    await expect(menu.getByRole("menuitem", { name: /^Paste/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("the menu works where the popover API is missing", async ({ page }) => {
    await login(page, "faculty");
    await page.addInitScript(() => {
      // A browser without popover support: no method, and the selector is a syntax error.
      Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
      Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
      const matches = Element.prototype.matches;
      Element.prototype.matches = function (this: Element, selector: string) {
        if (selector.includes(":popover-open")) throw new DOMException("not a valid selector", "SyntaxError");
        return matches.call(this, selector);
      };
    });
    const boardId = await seedBoard(page, cardsTwo);
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await canvas.locator('[data-shape-id="seed-1"]').click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("Group is reachable with the arrows in Slides and its reason is described, but Enter does nothing", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{ kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "", slide: true }], { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await openSlide(page, /Slide 1\b/);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    await canvas.locator('[data-shape-id="seed-1"]').click({ button: "right", position: { x: 40, y: 40 } });
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    const group = menu.getByRole("menuitem", { name: /^Group/ });
    await expect(menu).toBeVisible();
    for (let step = 0; step < 12 && !(await group.evaluate((node) => node === document.activeElement)); step += 1) await page.keyboard.press("ArrowDown");
    await expect(group).toBeFocused();
    const described = await group.evaluate((node) => {
      const id = node.getAttribute("aria-describedby");
      return id ? document.getElementById(id)?.textContent : null;
    });
    expect(described).toBe("Switch to Freeform to select several, snap, align or group.");
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await expect(group).toBeFocused();
  });

  const inspectorOf = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const toast = (page: Page, text: string) => page.getByRole("status").getByText(text, { exact: true });

  test("copied shapes do not follow a sign-out to the next person in the same tab", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, cardsTwo);
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    // Copy only: an edit still waiting to save would make the old sign-out end in a 401 and a hard redirect, which clears memory by accident.
    await page.keyboard.press("ControlOrMeta+c");
    await expect(toast(page, "Copied")).toBeVisible();
    await page.getByRole("button", { name: /Demo Teacher/ }).last().click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await page.waitForURL(/\/login/);
    await page.getByLabel("Username").fill("faculty-north");
    await page.getByLabel("Password").fill("123456");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
    // Still the same document: client-side navigation only, so module state would survive if nothing cleared it.
    await page.getByRole("link", { name: "Space", exact: true }).first().click();
    await page.getByLabel("What should the board hold?").fill("North board");
    await page.getByRole("button", { name: "Make a board" }).click();
    await expect(page).toHaveURL(/\/space\/board-/);
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue("North board");
    const north = page.getByRole("region", { name: "Canvas" });
    const before = await north.locator("[data-shape-id]").count();
    expect(before).toBeGreaterThan(0);
    await page.keyboard.press("ControlOrMeta+v");
    await settle(page);
    // Nothing was pasted: no new shape, nothing to undo, nothing to save.
    await expect(north.locator("[data-shape-id]")).toHaveCount(before);
    await expect(history(page).getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
    await expect(inspectorOf(page).getByRole("button", { name: "Save edits", exact: true })).toBeDisabled();
  });

  test("an edit made in the last second is saved before sign-out, not lost to a 401", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    await setX(page, 321);
    expect(puts).toHaveLength(0);
    await page.getByRole("button", { name: /Demo Teacher/ }).last().click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await page.waitForURL(/\/login/);
    expect(puts).toHaveLength(1);
    // Sign in again by the API (the page's clock is stopped) and read what the server holds.
    const again = await page.request.post("/api/auth/login", { data: { username: "faculty", password: "123456" } });
    expect(again.ok()).toBeTruthy();
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(321);
  });

  test("a long prompt becomes capped text, so the board still saves", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, cardsTwo);
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    const prompt = page.getByLabel("Agent prompt");
    await expect(prompt).toHaveAttribute("maxlength", "100000");
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveAttribute("maxlength", "100000");
    // `fill` sets the value whole, past the field's own limit, like a paste would on some browsers.
    await prompt.fill("w".repeat(150_000));
    const sent = page.waitForResponse(isBoardPut);
    await page.getByRole("button", { name: "Draft section" }).click();
    const response = await sent;
    expect(response.status()).toBe(200);
    const read = await readBoard(page, boardId);
    expect(Math.max(...read.shapes.map((shape) => shape.text.length))).toBeLessThanOrEqual(100_000);
    expect(JSON.stringify(read.log).length).toBeGreaterThan(100_000);
    await expect(status(page)).toHaveText("Saved");
  });

  test("the server holds a new board's title and prompt to the same limit", async ({ page }) => {
    await login(page, "faculty");
    const make = (title: string, prompt: string) => page.request.post("/api/harness/boards", { data: { title, prompt } });
    expect((await make("x".repeat(100_001), "p")).status()).toBe(400);
    expect((await make("t", "p".repeat(100_001))).status()).toBe(400);
    const ok = await make("x".repeat(100_000), "p".repeat(100_000));
    expect(ok.status()).toBe(200);
    const { boardId } = (await ok.json()) as { boardId: string };
    // Such a board saves, because its own text is within the limit.
    const board = await readBoard(page, boardId);
    const saved = await page.request.put(`/api/harness/boards/${boardId}`, { data: { title: board.title, mode: board.mode, shapes: board.shapes, log: board.log } });
    expect(saved.status()).toBe(200);
    const long = await page.request.put(`/api/harness/boards/${boardId}`, { data: { title: "x".repeat(100_001) } });
    expect(long.status()).toBe(400);
  });

  test("an autosave that failed tries again by itself, slowing down, and stops when it works", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    let refuse = 3;
    await page.route(/\/api\/harness\/boards\/[^/]+$/, (route) => {
      if (route.request().method() !== "PUT" || refuse <= 0) return route.continue();
      refuse -= 1;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) });
    });
    await setX(page, 140);
    await page.clock.runFor(1000);
    await expect.poll(() => puts.length).toBe(1);
    await expect(status(page)).toHaveText("Not saved");
    // The first retry is 2 s after the failure, the next 4 s: nothing before then.
    await page.clock.runFor(1900);
    await settle(page);
    expect(puts).toHaveLength(1);
    await page.clock.runFor(200);
    await expect.poll(() => puts.length).toBe(2);
    await page.clock.runFor(3900);
    await settle(page);
    expect(puts).toHaveLength(2);
    await page.clock.runFor(200);
    await expect.poll(() => puts.length).toBe(3);
    // The fourth try is the first that gets through.
    await page.clock.runFor(8100);
    await expect.poll(() => puts.length).toBe(4);
    await expect(status(page)).toHaveText("Saved");
    expect((await readBoard(page, boardId)).shapes[0]?.x).toBe(140);
    // Synced: no more requests.
    await page.clock.runFor(60_000);
    await settle(page);
    expect(puts).toHaveLength(4);
  });

  test("hiding the page or leaving it sends a pending edit at once", async ({ page }) => {
    const { boardId, puts } = await openTimed(page);
    await setX(page, 150);
    expect(puts).toHaveLength(0);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => puts.length).toBe(1);
    await expect.poll(async () => (await readBoard(page, boardId)).shapes[0]?.x).toBe(150);
    await setX(page, 160);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect.poll(async () => (await readBoard(page, boardId)).shapes[0]?.x).toBe(160);
    // Nothing pending, nothing sent.
    const count = puts.length;
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await settle(page);
    expect(puts).toHaveLength(count);
  });
});

test.describe("Fix wave 3: Slides geometry, paste origin, sign-out, flush and retries", () => {
  const undo = (page: Page) => history(page).getByRole("button", { name: "Undo", exact: true });
  const toast = (page: Page, text: string) => page.getByRole("status").getByText(text, { exact: true });
  const selectedIdsOf = (canvas: Locator) => canvas.locator('[data-selected="true"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape-id")));

  test("in Slides a slide's place cannot be edited, and its text still can", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "Slide one", slide: true },
        { kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "Slide two", slide: true },
      ],
      { mode: "slides" },
    );
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await openSlide(page, /Slide one/);
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    expect(await selectedIdsOf(canvas)).toEqual(["seed-1"]);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    const PLACE = "A slide's place follows its order. Reorder slides in the grid.";
    for (const name of ["X position", "Y position", "Rotation in degrees"]) await expect(inspector.getByLabel(name)).toBeDisabled();
    // Its size is its own: the open slide is drawn at its stored box.
    for (const name of ["Width", "Height"]) await expect(inspector.getByLabel(name)).toBeEnabled();
    await expect(inspector.getByText(PLACE, { exact: true })).toBeVisible();
    // An arrow says why, once per press, and leaves no step and no badge.
    await page.keyboard.press("ArrowRight");
    await expect(toast(page, PLACE)).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await expect(page.getByText("Edits since last save", { exact: true })).toHaveCount(0);
    // A drag on the slide, a pull on its corner and a pull on its rotate handle change nothing either.
    const box = await shapeBoxById(page, "seed-1");
    // The margin of the slide, outside its text part (which is a part of the slide and does move).
    const edge = { x: box.x + box.width * 0.98, y: box.y + box.height * 0.97 };
    await dragBy(page, edge, { x: edge.x + 60, y: edge.y + 40 });
    await dragBy(page, { x: box.x + box.width, y: box.y + box.height }, { x: box.x + box.width + 50, y: box.y + box.height + 30 });
    await dragBy(page, { x: box.x + box.width / 2, y: box.y - 32 }, { x: box.x + box.width, y: box.y - 10 });
    await expect(undo(page)).toBeDisabled();
    await expect(page.getByText("Edits since last save", { exact: true })).toHaveCount(0);
    expect(await selectedIdsOf(canvas)).toEqual(["seed-1"]);
    // Its text is still editable, and that is an edit.
    await inspector.getByLabel("Text", { exact: true }).fill("Slide one, revised");
    await expect(page.getByText("Edits since last save", { exact: true })).toBeVisible();
    await expect(undo(page)).toBeEnabled();
  });

  test("a nested frame can be pasted inside a frame or a group, a slide cannot", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [
      { kind: "frame", x: 40, y: 40, w: 400, h: 300, text: "" },
      { kind: "frame", parentId: "seed-1", x: 20, y: 60, w: 120, h: 80, text: "" },
      { kind: "text", parentId: "seed-1", x: 200, y: 20, w: 100, h: 30, text: "Note" },
      { kind: "group", x: 520, y: 40, w: 160, h: 100, text: "" },
      { kind: "text", parentId: "seed-4", x: 0, y: 0, w: 100, h: 60, text: "Kid" },
    ]);
    await page.goto(`/space/${boardId}`);
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.locator('[data-shape-id="seed-1"]')).toBeVisible();
    await page.getByRole("tab", { name: "Layers" }).click();
    const frameRows = page.getByRole("button", { name: "Layer Frame", exact: true });
    const pick = async (id: string) => {
      for (const row of await frameRows.all()) {
        await row.click();
        if ((await selectedIdsOf(canvas)).join() === id) return;
      }
      throw new Error(`No frame row selects ${id}`);
    };
    const layer = (name: string) => page.getByRole("button", { name: `Layer ${name}`, exact: true });
    await pick("seed-2");
    await page.keyboard.press("ControlOrMeta+c");
    await layer("Note").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(6);
    await layer("Kid").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(7);
    await expect(toast(page, "Frames stay on the board's top level.")).toHaveCount(0);
    // The top-level frame is a slide: it stays at the top level.
    await pick("seed-1");
    await page.keyboard.press("ControlOrMeta+c");
    await layer("Kid").click();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(toast(page, "Frames stay on the board's top level.").first()).toBeVisible();
    await expect(canvas.locator("[data-shape-id]")).toHaveCount(7);
  });

  test("sign-out does not wait for a save that never answers", async ({ page }) => {
    const { puts } = await openTimed(page);
    await page.route(/\/api\/harness\/boards\/[^/]+$/, (route) => (route.request().method() === "PUT" ? new Promise<void>(() => {}) : route.continue()));
    await setX(page, 321);
    await page.getByRole("button", { name: /Demo Teacher/ }).last().click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect.poll(() => puts.length).toBe(1);
    await settle(page);
    // Short of 3 s it is still waiting.
    await page.clock.runFor(1500);
    await settle(page);
    await expect(page).not.toHaveURL(/\/login/);
    await page.clock.runFor(1600);
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("hiding the page during a drag sends nothing, and the dropped shape goes out once", async ({ page }) => {
    const { puts } = await openTimed(page);
    const box = await shapeBox(page, "Card A");
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y + 20, { steps: 6 });
    await settle(page);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await settle(page);
    // A round trip to the server after the event: a request the event started would have been seen by now.
    await page.evaluate(() => fetch("/api/harness/boards").then((response) => response.status));
    expect(puts).toHaveLength(0);
    await page.mouse.move(from.x + 140, from.y + 20, { steps: 6 });
    await page.mouse.up();
    await settle(page);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0].shapes[0].x).toBeGreaterThan(80 + 100);
  });

  test("autosave stops retrying after six failures, and the next edit or a Save starts it again", async ({ page }) => {
    const { puts } = await openTimed(page);
    let refuse = true;
    await page.route(/\/api\/harness\/boards\/[^/]+$/, (route) => {
      if (route.request().method() !== "PUT" || !refuse) return route.continue();
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "down" }) });
    });
    await setX(page, 140);
    await page.clock.runFor(1000);
    await expect.poll(() => puts.length).toBe(1);
    // The waits are 2 s, 4 s, 8 s, 16 s, 16 s. A request is seen before its failure has armed the next timer, so time moves in small steps until the next try goes out.
    for (const attempt of [2, 3, 4, 5, 6]) {
      await expect.poll(async () => {
        await page.clock.runFor(2000);
        return puts.length;
      }, { timeout: 30_000, intervals: [50] }).toBe(attempt);
    }
    for (let round = 0; round < 6; round += 1) {
      await page.clock.runFor(20_000);
      await settle(page);
    }
    expect(puts).toHaveLength(6);
    await expect(status(page)).toHaveText("Not saved");
    // An explicit Save is one more try, and a failed one starts the slow retries over.
    await headerSave(page).click();
    await expect.poll(() => puts.length).toBe(7);
    await expect(status(page)).toHaveText("Not saved");
    await expect.poll(async () => {
      await page.clock.runFor(500);
      return puts.length;
    }, { timeout: 15_000, intervals: [50] }).toBe(8);
    // The next edit is saved after the usual wait, and when it works the board is saved.
    refuse = false;
    await setX(page, 150);
    await page.clock.runFor(1100);
    await expect(status(page)).toHaveText("Saved");
  });
});
