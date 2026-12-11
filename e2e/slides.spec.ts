import { expect, test, type Locator, type Page } from "@playwright/test";
import type { AgentEntry, Board, Shape } from "../src/lib/domain";
import { audit, expectKnown, login, noOverflow, reset } from "./helpers";
import { dragBy, seedBoard, shapeBoxById } from "./space-helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

// Later Phase 4b tasks fill these.
test.describe("Data fields", () => {
  const cite = { docId: "doc-attendance-new", title: "Sample policy", page: 2 };
  const log: AgentEntry[] = [{ id: "log-1", kind: "step", label: "Drafted 1 frame", state: "done", items: [{ text: "Hook", shapeId: "seed-1" }, { text: "Sample policy, p. 2", href: "/library/doc-attendance-new" }] }];

  test("generated, cite and step items round-trip", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{ generated: true, cite }]);
    expect((await page.request.put(`/api/harness/boards/${boardId}`, { data: { log } })).ok()).toBeTruthy();
    const { board } = (await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board };
    expect(board.shapes[0]).toMatchObject({ generated: true, cite });
    expect(board.saved?.shapes[0]).toMatchObject({ generated: true, cite });
    expect(board.log).toEqual(log);
  });

  test("bad values are refused and nothing is stored", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{}]);
    const read = async () => ((await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board }).board;
    const before = await read();
    const shape = before.shapes[0] as Shape;
    const status = async (data: object) => (await page.request.put(`/api/harness/boards/${boardId}`, { data })).status();
    const step = (items: unknown) => ({ log: [{ id: "log-1", kind: "step", label: "Drafted 1 frame", state: "done", items }] });

    for (const extra of [{ generated: false }, { generated: null }, { cite: null }, { cite: { ...cite, page: 0 } }, { cite: { ...cite, page: 1.5 } }, { cite: { docId: "d", page: 1 } }, { cite: { ...cite, title: "x".repeat(100_001) } }, { cite: { ...cite, docId: "" } }, { cite: { ...cite, docId: "\ud800" } }, { cite: { ...cite, docId: "doc one" } }, { cite: { ...cite, docId: "../doc" } }]) {
      expect(await status({ shapes: [{ ...shape, ...extra }] }), JSON.stringify(extra).slice(0, 80)).toBe(400);
    }
    for (const href of ["library/doc", "https://example.test", "javascript:alert(1)", "//example.test", "/\\example.test", "/\t/example.test", "/\n/example.test", "/\r\\example.test", "/library/a b", "/library\u0000", "/library\u007f"]) {
      expect(await status(step([{ text: "a", href }])), JSON.stringify(href)).toBe(400);
    }
    expect(await status(step([{ text: "x".repeat(100_001) }]))).toBe(400);
    expect(await status(step(Array.from({ length: 201 }, () => ({ text: "a" }))))).toBe(400);
    expect(await read()).toEqual(before);
    expect(await status(step(Array.from({ length: 200 }, () => ({ text: "a" }))))).toBe(200);
  });
});
test.describe("Templates", () => {
  const post = (page: Page, data: object) => page.request.post("/api/harness/boards", { data });
  const make = async (page: Page, data: object) => {
    const made = await post(page, data);
    expect(made.status()).toBe(200);
    const { boardId } = (await made.json()) as { boardId: string };
    return ((await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board }).board;
  };
  const lines = (board: Board) => board.log.map((entry) => [entry.kind, entry.kind === "step" ? entry.label : entry.text]);
  const noRead = "Sample draft. No file was read. Teacher review required.";

  test.beforeEach(async ({ page }) => {
    await login(page, "faculty");
  });

  test("a template board takes the template's name, frames, mode and log", async ({ page }) => {
    const board = await make(page, { templateId: "exit-ticket" });
    expect(board).toMatchObject({ title: "Exit ticket", mode: "slides", templateId: "exit-ticket", prompt: "" });
    expect(board.shapes).toHaveLength(4);
    expect(board.shapes[0]?.text.startsWith("Exit ticket")).toBe(true);
    expect(board.shapes.some((shape) => "generated" in shape)).toBe(false);
    expect(lines(board)).toEqual([["step", "Opened the Exit ticket template"], ["note", "Template text is a starting point. Edit it before class."]]);
    expect(board.saved).toEqual({ title: board.title, mode: board.mode, shapes: board.shapes, log: board.log });
  });

  test("a typed title wins, a blank one takes the template's name, and attached adds nothing", async ({ page }) => {
    expect(await make(page, { templateId: "lesson-45", title: "Fractions" })).toMatchObject({ title: "Fractions", mode: "freeform" });
    const board = await make(page, { templateId: "lesson-45", title: "   ", prompt: "Fractions", attached: true });
    expect(board).toMatchObject({ title: "45-minute lesson plan", prompt: "Fractions" });
    expect(lines(board).map(([, text]) => text)).toEqual(["Opened the 45-minute lesson plan template", "Template text is a starting point. Edit it before class."]);
  });

  test("blank gives a Slides board with no shapes", async ({ page }) => {
    const board = await make(page, { templateId: "blank" });
    expect(board).toMatchObject({ title: "Blank board", mode: "slides", shapes: [] });
  });

  test("an unknown template, a bad attached flag or nothing to start from is refused", async ({ page }) => {
    const count = async () => ((await (await page.request.get("/api/harness/boards")).json()) as { boards: Board[] }).boards.length;
    const before = await count();
    for (const data of [{ templateId: "nope", prompt: "A short lesson." }, { templateId: "nope" }, {}, { title: "Only a title" }, { prompt: "" }, { prompt: "A short lesson.", attached: false }]) {
      expect((await post(page, data)).status(), JSON.stringify(data)).toBe(400);
    }
    expect(await count()).toBe(before);
  });

  test("a prompt board keeps its log, and attached says no file was read", async ({ page }) => {
    const plain = await make(page, { prompt: "A short lesson." });
    expect(plain.title).toBe("Untitled board");
    expect(lines(plain)).toEqual([["user", "A short lesson."], ["step", "Load sample frames"], ["step", "Drafted 1 frame"], ["note", "Draft-AI, teacher review required."]]);
    expect("templateId" in plain).toBe(false);

    const board = await make(page, { prompt: "A short lesson.", attached: true, file: "sample-lesson.pdf" });
    expect(lines(board)).toEqual([...lines(plain), ["note", noRead]]);
    expect(Object.keys(board).sort()).toEqual(Object.keys(plain).sort());
    expect(JSON.stringify(board)).not.toContain("sample-lesson");
    expect(board.saved?.log).toEqual(board.log);
  });
});
test.describe("Thumbnails", () => {
  let errors: string[] = [];
  const entry = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Slide thumbnail" }) });

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await login(page, "faculty");
    errors = [];
    await page.goto("/kit");
  });

  test.afterEach(() => {
    expect(errors).toEqual([]);
  });

  test("a thumbnail built from unsplit frame text shows that text", async ({ page }) => {
    const tile = entry(page).getByRole("img", { name: "Sample slide with text" });
    await expect(tile.getByText("Food chains")).toBeVisible();
    await expect(tile.getByText("Name one producer.")).toBeVisible();
  });

  test("it holds nothing focusable and no shape id, and an unnamed one is hidden", async ({ page }) => {
    const tiles = entry(page).locator("[data-slide-thumb]");
    await expect(tiles).toHaveCount(3);
    await expect(tiles.getByText("Food chains").first()).toBeVisible();
    await expect(entry(page).locator("a[href], button, input, textarea, select, [tabindex], [contenteditable]")).toHaveCount(0);
    await expect(entry(page).locator("[data-shape-id]")).toHaveCount(0);
    await expect(entry(page).locator("[data-slide-thumb] > [inert]")).toHaveCount(3);
    await expect(entry(page).locator('[data-slide-thumb][aria-hidden="true"]')).toHaveCount(1);
  });

  for (const width of [1440, 375]) {
    test(`an A4 frame sits inside its 16:9 tile at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const tile = entry(page).getByRole("img", { name: "Sample A4 page" });
      const face = tile.locator("[inert] > div");
      await expect(face).toBeVisible();
      await expect
        .poll(async () => {
          const outer = await tile.boundingBox();
          const inner = await face.boundingBox();
          if (!outer || !inner) return null;
          return {
            tile: Math.abs(outer.width / outer.height - 16 / 9) < 0.02,
            page: Math.abs(inner.width / inner.height - 595 / 842) < 0.01,
            tall: Math.abs(inner.height - outer.height) < 1,
            centered: Math.abs(inner.x + inner.width / 2 - (outer.x + outer.width / 2)) < 1 && Math.abs(inner.y - outer.y) < 1,
          };
        })
        .toEqual({ tile: true, page: true, tall: true, centered: true });
    });
  }
});
test.describe("Slides grid", () => {
  const FRAMES_TOP = "Frames stay on the board's top level.";
  const PLACE = "A slide's place follows its order. Reorder slides in the grid.";
  const FREEFORM = "Switch to Freeform to select several, snap, align or group.";
  const GRID_TOOLS = "Open a slide to add to it.";
  const FRAME_TOOL = "Frames are slides. Add a slide from the grid.";

  const deck: Partial<Shape>[] = [
    { kind: "frame", x: 80, y: 80, w: 640, h: 360, text: "Alpha slide", slide: true },
    { kind: "frame", x: 900, y: 500, w: 640, h: 360, text: "Beta slide", slide: true },
    { kind: "frame", x: 80, y: 900, w: 640, h: 360, text: "Hidden slide", hidden: true, slide: true },
    { kind: "rect", x: 10, y: 20, w: 120, h: 80 },
    { kind: "frame", x: 1700, y: 80, w: 595, h: 842, text: "A4 page", slide: true },
  ];

  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tiles = (page: Page) => grid(page).getByRole("option");
  const tile = (page: Page, name: RegExp) => grid(page).getByRole("option", { name });
  const back = (page: Page) => page.getByRole("button", { name: "All slides" });
  const add = (page: Page) => canvasOf(page).getByRole("button", { name: "Add slide" });
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const pill = (page: Page, name: string) => page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name, exact: true });
  const undo = (page: Page) => canvasOf(page).getByRole("group", { name: "History and zoom" }).getByRole("button", { name: "Undo", exact: true });
  const toast = (page: Page, text: string) => page.getByRole("status").getByText(text, { exact: true });
  const read = async (page: Page, id: string) => ((await (await page.request.get(`/api/harness/boards/${id}`)).json()) as { board: Board }).board;
  const drawnIds = (page: Page) => canvasOf(page).locator("[data-shape-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-shape-id")));

  async function open(page: Page, shapes: Partial<Shape>[] = deck, mode: "slides" | "freeform" = "slides") {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return boardId;
  }

  /** The whole open slide sits inside the canvas, centered. */
  async function expectFitted(page: Page, id: string) {
    await expect
      .poll(async () => {
        const stage = await canvasOf(page).boundingBox();
        const box = await canvasOf(page).locator(`[data-shape-id="${id}"]`).boundingBox();
        if (!stage || !box) return null;
        return {
          inside: box.x >= stage.x && box.y >= stage.y && box.x + box.width <= stage.x + stage.width && box.y + box.height <= stage.y + stage.height,
          centered: Math.abs(box.x + box.width / 2 - (stage.x + stage.width / 2)) < 2 && Math.abs(box.y + box.height / 2 - (stage.y + stage.height / 2)) < 2,
        };
      })
      .toEqual({ inside: true, centered: true });
  }

  test("a numbered grid of every top-level frame", async ({ page }) => {
    await open(page);
    await expect(tiles(page)).toHaveCount(3);
    await expect(grid(page)).toHaveAttribute("aria-multiselectable", "true");
    // The name is the number and the title: the thumbnail's own words are hidden from readers.
    for (const [index, name] of ["1 Alpha slide", "2 Beta slide", "3 A4 page"].entries()) await expect(tiles(page).nth(index)).toHaveAccessibleName(name);
    await expect(grid(page).getByText("Hidden slide")).toHaveCount(0);
    // Tiles are previews: nothing on them is a canvas shape, and a saved slide carries no badge.
    await expect(drawnIds(page)).resolves.toEqual([]);
    await expect(grid(page).getByText("Draft-AI")).toHaveCount(0);
  });

  test("a click selects a tile, and Shift adds", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).click();
    await expect(tile(page, /Beta/)).toHaveAttribute("aria-selected", "true");
    await expect(tile(page, /Alpha/)).toHaveAttribute("aria-selected", "false");
    await tile(page, /Alpha/).click({ modifiers: ["Shift"] });
    await expect(grid(page).locator('[aria-selected="true"]')).toHaveCount(2);
    await expect(inspector(page).getByText("2 objects selected")).toBeVisible();
  });

  test("Enter and double-click open, All slides returns", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).focus();
    await page.keyboard.press("Enter");
    await expect(back(page)).toBeVisible();
    await expect(grid(page)).toHaveCount(0);
    await expect(canvasOf(page).locator('[data-shape-id="seed-2"]')).toHaveAttribute("data-selected", "true");
    await back(page).click();
    await expect(grid(page)).toBeVisible();
    await expect(tile(page, /Beta/)).toHaveAttribute("aria-selected", "true");
    // Focus comes back to the slide that was open.
    await expect(tile(page, /Beta/)).toBeFocused();
    await tile(page, /Alpha/).dblclick();
    await expect(back(page)).toBeVisible();
    await expect(canvasOf(page).locator('[data-shape-id="seed-1"]')).toHaveAttribute("data-selected", "true");
  });

  test("the open slide is drawn at its stored box and only it", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).dblclick();
    await expect.poll(() => drawnIds(page)).toEqual(["seed-2", "seed-2-text"]);
    await expect(inspector(page).getByLabel("X position")).toHaveValue("900");
    await expect(inspector(page).getByLabel("Y position")).toHaveValue("500");
    await expectFitted(page, "seed-2");
    // A wide stage keeps 64 px on each side.
    const stage = await canvasOf(page).boundingBox();
    expect((await shapeBoxById(page, "seed-2")).width).toBeCloseTo((stage?.width ?? 0) - 128, 0);
    // An A4 frame is drawn at its own size, not at 16:9.
    await back(page).click();
    await tile(page, /A4 page/).dblclick();
    await expectFitted(page, "seed-5");
    const box = await shapeBoxById(page, "seed-5");
    expect(box.width / box.height).toBeCloseTo(595 / 842, 2);
  });

  test("a board left with a slide open shows that slide again on the way back", async ({ page }) => {
    await open(page);
    await tile(page, /A4 page/).dblclick();
    await expectFitted(page, "seed-5");
    // By client links, so the store still holds the open slide.
    await page.getByRole("link", { name: "Space", exact: true }).first().click();
    await page.getByRole("region", { name: "Recent boards" }).getByRole("link").filter({ has: page.getByText("Test board", { exact: true }) }).click();
    await expect(back(page)).toBeVisible();
    await expectFitted(page, "seed-5");
  });

  test("Esc deselects first, then returns", async ({ page }) => {
    await open(page);
    await tile(page, /Alpha/).dblclick();
    const selected = canvasOf(page).locator('[data-selected="true"]');
    await expect(selected).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(selected).toHaveCount(0);
    await expect(back(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(grid(page)).toBeVisible();
    await expect(tile(page, /Alpha/)).toHaveAttribute("aria-selected", "true");
  });

  test("deleting the open slide returns to the grid and Undo does not reopen it", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).dblclick();
    await expect(back(page)).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page)).toHaveCount(2);
    await undo(page).click();
    await expect(tiles(page)).toHaveText([/Alpha slide/, /Beta slide/, /A4 page/]);
    await expect(back(page)).toHaveCount(0);
  });

  test("the seeded board opens on the grid with slide 1 selected and the inspector shown", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space/board-ecosystems");
    await expect(tiles(page)).toHaveCount(10);
    await expect(tiles(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(tiles(page).first()).toHaveAccessibleName(/Show, don't tell/);
    await expect(grid(page).locator('[aria-selected="true"]')).toHaveCount(1);
    await expect(inspector(page).getByLabel("X position")).toHaveValue("80");
    await expect(inspector(page).getByText(PLACE, { exact: true })).toBeVisible();
    // No camera on the grid: only the history buttons stay.
    await expect(canvasOf(page).getByRole("button", { name: "Zoom in" })).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
  });

  test("Freeform to Slides shows the grid", async ({ page }) => {
    await open(page, deck, "freeform");
    await expect(canvasOf(page).locator('[data-shape-id="seed-1"]')).toBeVisible();
    await page.getByRole("button", { name: "slides" }).click();
    await expect(tiles(page)).toHaveCount(3);
    await tile(page, /Alpha/).dblclick();
    await expect(back(page)).toBeVisible();
    // Another mode and back shows the grid again, not the slide that was open.
    await page.getByRole("group", { name: "Board mode" }).getByRole("button", { name: "freeform" }).click();
    await expect(back(page)).toHaveCount(0);
    await page.getByRole("group", { name: "Board mode" }).getByRole("button", { name: "slides" }).click();
    await expect(grid(page)).toBeVisible();
  });

  test("Add slide and the empty state", async ({ page }) => {
    const boardId = await open(page, [], "slides");
    const canvas = canvasOf(page);
    await expect(canvas.getByText("No slides yet.", { exact: true })).toBeVisible();
    await expect(canvas.getByText("Add a slide, or start from a template on Space home.", { exact: true })).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await add(page).click();
    await expect(tiles(page)).toHaveCount(1);
    await expect(tiles(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-space-announcer]")).toHaveText("Slide 1 added");
    await add(page).click();
    await expect(tiles(page)).toHaveCount(2);
    await expect(tiles(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-space-announcer]")).toHaveText("Slide 2 added");
    await expect(inspector(page).getByLabel("Width")).toHaveValue("640");
    await expect(inspector(page).getByLabel("Height")).toHaveValue("360");
    // One step each.
    await undo(page).click();
    await expect(tiles(page)).toHaveCount(1);
    await expect
      .poll(async () => (await read(page, boardId)).shapes.map((shape) => [shape.kind, shape.w, shape.h, shape.parentId ?? null]))
      .toEqual([["frame", 640, 360, null]]);
  });

  test("disabled fields look disabled and say why", async ({ page }) => {
    await open(page);
    const wrapper = (name: string) => inspector(page).getByLabel(name).locator("xpath=..");
    const look = (name: string) => wrapper(name).evaluate((node) => ({ opacity: getComputedStyle(node).opacity, cursor: getComputedStyle(node).cursor }));
    for (const name of ["X position", "Y position", "Rotation in degrees"]) {
      await expect(inspector(page).getByLabel(name)).toBeDisabled();
      expect(await look(name)).toEqual({ opacity: "0.5", cursor: "not-allowed" });
    }
    for (const name of ["Width", "Height"]) {
      await expect(inspector(page).getByLabel(name)).toBeEnabled();
      expect((await look(name)).opacity).toBe("1");
    }
    await expect(inspector(page).getByText(PLACE, { exact: true })).toBeVisible();
    // An arrow on the slide says the same, and records nothing.
    await page.keyboard.press("ArrowRight");
    await expect(toast(page, PLACE)).toBeVisible();
    await expect(undo(page)).toBeDisabled();
  });

  test("the tools are off in the grid, and Frame in an open slide", async ({ page }) => {
    await open(page);
    for (const name of ["Frame", "Frame sizes", "Rectangle", "More shapes", "Text", "Draw", "Comment"]) {
      await expect(pill(page, name)).toBeDisabled();
      await expect(pill(page, name)).toHaveAttribute("title", GRID_TOOLS);
    }
    await page.keyboard.press("t");
    await expect(pill(page, "Move")).toHaveAttribute("aria-pressed", "true");
    await tile(page, /Alpha/).dblclick();
    await expect(pill(page, "Frame")).toBeDisabled();
    await expect(pill(page, "Frame")).toHaveAttribute("title", FRAME_TOOL);
    for (const name of ["Rectangle", "Text", "Draw", "Comment"]) await expect(pill(page, name)).toBeEnabled();
    await page.keyboard.press("f");
    await expect(pill(page, "Move")).toHaveAttribute("aria-pressed", "true");
  });

  test("a shape added in an open slide belongs to it", async ({ page }) => {
    const boardId = await open(page);
    await tile(page, /Beta/).dblclick();
    await expectFitted(page, "seed-2");
    // A tool press on the slide itself adds, and so does Enter.
    const slide = await shapeBoxById(page, "seed-2");
    await page.keyboard.press("t");
    await page.mouse.click(slide.x + slide.width * 0.3, slide.y + slide.height * 0.6);
    await expect.poll(async () => (await drawnIds(page)).length).toBe(3);
    await page.keyboard.press("r");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await drawnIds(page)).length).toBe(4);
    await back(page).click();
    await expect(tiles(page)).toHaveCount(3);
    // The thumbnail shows the new part.
    await expect(tile(page, /Beta/).getByText("New frame")).toBeVisible();
    const parts = async () => (await read(page, boardId)).shapes.filter((shape) => !shape.id.startsWith("seed-"));
    await expect.poll(async () => (await parts()).map((shape) => [shape.kind, shape.parentId])).toEqual([["text", "seed-2"], ["rect", "seed-2"]]);
    // The press was 30% across and 60% down the slide, in the slide's own coordinates.
    const [text] = await parts();
    expect(Math.abs((text?.x ?? 0) - 192)).toBeLessThan(3);
    expect(Math.abs((text?.y ?? 0) - 216)).toBeLessThan(3);
    await page.reload();
    await tile(page, /Beta/).dblclick();
    await expect.poll(async () => (await drawnIds(page)).length).toBe(4);
  });

  test("a locked slide takes no new shape", async ({ page }) => {
    await open(page, [{ kind: "frame", x: 0, y: 0, w: 640, h: 360, text: "Locked one", locked: true, slide: true }]);
    await tile(page, /Locked one/).dblclick();
    await expect(pill(page, "Text")).toBeDisabled();
    await expect(pill(page, "Text")).toHaveAttribute("title", "Locked. Unlock to edit.");
  });

  test("group and align in the grid refuse with the frames note", async ({ page }) => {
    await open(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect(grid(page).locator('[aria-selected="true"]')).toHaveCount(3);
    await expect(inspector(page).getByText(FRAMES_TOP, { exact: true })).toBeVisible();
    await expect(inspector(page).getByRole("button", { name: "Align left" })).toBeDisabled();
    await page.keyboard.press("ControlOrMeta+g");
    await expect(toast(page, FRAMES_TOP)).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await tile(page, /Beta/).click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu.getByRole("menuitem", { name: /^Group/ })).toHaveAttribute("aria-disabled", "true");
    await expect(menu.getByRole("menuitem", { name: /^Group/ })).toHaveAttribute("title", FRAMES_TOP);
    await expect(menu.getByRole("menuitem", { name: /^Ungroup/ })).toHaveAttribute("title", FREEFORM);
    await menu.getByRole("menuitem", { name: /^Duplicate/ }).click();
    await expect(tiles(page)).toHaveCount(6);
  });

  test("a draft made in an open slide returns to the grid with the new slide selected", async ({ page }) => {
    await open(page);
    await tile(page, /Alpha/).dblclick();
    await page.getByLabel("Agent prompt").fill("Gamma slide");
    await page.getByRole("button", { name: "Draft section" }).click();
    await expect(grid(page)).toBeVisible();
    await expect(tiles(page)).toHaveCount(4);
    await expect(tile(page, /Gamma slide/)).toHaveAttribute("aria-selected", "true");
    await expect(grid(page).locator('[aria-selected="true"]')).toHaveCount(1);
    await expect(tile(page, /Gamma slide/).getByText("Draft-AI", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(grid(page).getByText("Draft-AI")).toHaveCount(0);
  });

  test("the grid takes dropped words, not a file or an empty drag", async ({ page }) => {
    await open(page, [{ kind: "frame", x: 80, y: 80, w: 640, h: 360, text: "Alpha slide", slide: true }]);
    const drop = async (what: "file" | "nothing" | "blank" | "words") => {
      const dataTransfer = await page.evaluateHandle((kind) => {
        const data = new DataTransfer();
        if (kind === "file") {
          data.items.add(new File(["x"], "sample-lesson.pdf", { type: "application/pdf" }));
          // Some systems add the file's path as text too.
          data.setData("text/plain", "sample-lesson.pdf");
        }
        if (kind === "blank") data.setData("text/plain", "  \n ");
        if (kind === "words") data.setData("text/plain", "Dropped words");
        return data;
      }, what);
      await grid(page).dispatchEvent("drop", { dataTransfer });
    };
    await drop("file");
    await drop("nothing");
    await drop("blank");
    await drop("words");
    // The words land last, so by then the three before them have added nothing.
    await expect(tiles(page)).toHaveCount(2);
    await expect(tiles(page).nth(1)).toContainText("Dropped words");
  });

  test("Generate on an empty slide writes words the open slide shows", async ({ page }) => {
    await open(page, []);
    await add(page).click();
    await page.getByLabel("Agent prompt").fill("Water cycle");
    await pill(page, "Generate").click();
    await expect(tiles(page)).toHaveCount(1);
    await tiles(page).first().dblclick();
    await expect(canvasOf(page).getByText("Water cycle", { exact: true })).toBeVisible();

    // With nothing typed it still writes, and the open slide still shows it.
    await back(page).click();
    await add(page).click();
    await pill(page, "Generate").click();
    await expect(tiles(page)).toHaveCount(2);
    await expect(tiles(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await tiles(page).nth(1).dblclick();
    await expect(canvasOf(page).getByText("Draft section", { exact: true })).toBeVisible();
  });

  test("the keyboard menu opens on the selected tile", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).click();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Canvas menu" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^Copy/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(tile(page, /Beta/)).toBeFocused();
  });

  test("the grid and an open slide have no serious axe violation", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space/board-ecosystems");
    await expect(tiles(page)).toHaveCount(10);
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "slide-grid" });
    await tiles(page).first().dblclick();
    await expect(back(page)).toBeVisible();
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "open-slide" });
  });

  test.describe("375", () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test("a tap opens", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/space/board-ecosystems");
      await expect(tiles(page)).toHaveCount(10);
      // View only: no Add slide, and no horizontal overflow.
      await expect(add(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const tileWidth = (await tiles(page).nth(1).boundingBox())?.width ?? 0;
      expect(tileWidth).toBeGreaterThan(300);
      await tiles(page).nth(1).tap();
      await expect(back(page)).toBeVisible();
      // Opening a slide never shows it smaller than its tile did.
      const frame = canvasOf(page).locator("[data-shape-id]").first();
      await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(tileWidth - 0.5);
      const fitted = await frame.boundingBox();
      expect((fitted?.x ?? -1) >= 0 && (fitted?.x ?? 0) + (fitted?.width ?? 0) <= 375).toBe(true);
      const button = await back(page).boundingBox();
      expect(button?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expect(canvasOf(page).locator("[data-shape-id]").first()).toBeVisible();
      await back(page).tap();
      await expect(grid(page)).toBeVisible();
      // A double tap opens on the first one; the second lands on the slide, which stays view only.
      await tiles(page).nth(1).dblclick();
      await expect(back(page)).toBeVisible();
      await expect(canvasOf(page).getByRole("textbox")).toHaveCount(0);
    });
  });
});
test.describe("Grid keyboard", () => {
  const deck: Partial<Shape>[] = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"].map((name, index) => ({ kind: "frame", x: 80 + index * 700, y: 80, w: 640, h: 360, text: `${name} slide`, slide: true }));
  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tiles = (page: Page) => grid(page).getByRole("option");
  const tile = (page: Page, name: RegExp) => grid(page).getByRole("option", { name });
  const add = (page: Page) => canvasOf(page).getByRole("button", { name: "Add slide" });
  const pill = (page: Page, name: string) => page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name, exact: true });
  const toast = (page: Page) => page.getByRole("status").filter({ hasText: /deleted/ });
  const said = (page: Page) => page.locator("[data-space-announcer]");
  const picked = (page: Page) => grid(page).locator('[aria-selected="true"]');

  async function open(page: Page, shapes: Partial<Shape>[] = deck) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(canvasOf(page)).toBeVisible();
  }

  test("arrows, Home and End move focus, not the selection", async ({ page }) => {
    await open(page);
    // One tab stop: the selected slide.
    await expect(grid(page).locator('[tabindex="0"]')).toHaveCount(1);
    await expect(tiles(page).first()).toHaveAttribute("tabindex", "0");
    await tiles(page).first().focus();
    for (const [key, index] of [["ArrowRight", 1], ["ArrowDown", 2], ["ArrowLeft", 1], ["ArrowUp", 0], ["ArrowLeft", 0], ["End", 4], ["ArrowRight", 4], ["Home", 0], ["Shift+ArrowRight", 1]] as const) {
      await page.keyboard.press(key);
      await expect(tiles(page).nth(index), key).toBeFocused();
    }
    await expect(grid(page).locator('[tabindex="0"]')).toHaveCount(1);
    await expect(tiles(page).nth(1)).toHaveAttribute("tabindex", "0");
    await expect(picked(page)).toHaveCount(1);
    await expect(tiles(page).first()).toHaveAttribute("aria-selected", "true");
    // The arrows belong to the grid: the slide's place note stays quiet.
    await expect(page.getByRole("status").getByText("A slide's place follows its order. Reorder slides in the grid.")).toHaveCount(0);
  });

  test("Shift toggles, by Space and by click", async ({ page }) => {
    await open(page);
    await tiles(page).first().focus();
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Space");
    await expect(picked(page)).toHaveText([/Alpha/, /Epsilon/]);
    await expect(said(page)).toHaveText("2 objects selected");
    await page.keyboard.press("Shift+Space");
    await expect(picked(page)).toHaveText([/Alpha/]);
    await tile(page, /Gamma/).click({ modifiers: ["Shift"] });
    await expect(picked(page)).toHaveText([/Alpha/, /Gamma/]);
    await expect(tile(page, /Gamma/)).toHaveAttribute("tabindex", "0");
    await tile(page, /Gamma/).click({ modifiers: ["Shift"] });
    await expect(picked(page)).toHaveText([/Alpha/]);
    // Space alone takes only the focused slide.
    await page.keyboard.press("Space");
    await expect(picked(page)).toHaveText([/Gamma/]);
  });

  test("Delete toasts, keeps focus in the grid, and Undo restores", async ({ page }) => {
    await open(page);
    await tile(page, /Beta/).click();
    await page.keyboard.press("Delete");
    await expect(toast(page)).toContainText("Slide deleted");
    await expect(tiles(page)).toHaveCount(4);
    await expect(tile(page, /Gamma/)).toBeFocused();
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(tiles(page)).toHaveText([/Alpha/, /Beta/, /Gamma/, /Delta/, /Epsilon/]);

    await tile(page, /Delta/).click();
    await tile(page, /Epsilon/).click({ modifiers: ["Shift"] });
    await page.keyboard.press("Backspace");
    await expect(toast(page)).toContainText("2 slides deleted");
    await expect(tile(page, /Gamma/)).toBeFocused();
    // A slide added since: the toast's Undo still brings back what it names, and keeps the new one.
    await add(page).click();
    await expect(tiles(page)).toHaveCount(4);
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(tiles(page)).toHaveCount(6);
    for (const name of [/Delta/, /Epsilon/, /Slide \d/]) await expect(tile(page, name)).toHaveCount(1);
  });

  test("Delete from the menu toasts too, and the last one leaves focus on Add slide", async ({ page }) => {
    await open(page, deck.slice(0, 1));
    await tiles(page).first().focus();
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menu", { name: "Canvas menu" }).getByRole("menuitem", { name: /^Delete/ }).click();
    await expect(toast(page)).toContainText("Slide deleted");
    await expect(canvasOf(page).getByText("No slides yet.", { exact: true })).toBeVisible();
    await expect(add(page)).toBeFocused();
  });

  test("Add slide by keyboard", async ({ page }) => {
    await open(page, []);
    // Opening an empty board takes no focus.
    await expect(add(page)).toBeVisible();
    await expect(add(page)).not.toBeFocused();
    await add(page).focus();
    await page.keyboard.press("Enter");
    await expect(tiles(page)).toHaveCount(1);
    await expect(add(page)).toBeFocused();
    // One thing is said, not the count on top of it.
    await expect(said(page)).toHaveText("Slide 1 added");
    await expect(page.getByText("Slide 1 added", { exact: true })).toHaveCount(1);
    await page.keyboard.press("Space");
    await expect(tiles(page)).toHaveCount(2);
    await expect(add(page)).toBeFocused();
    await expect(said(page)).toHaveText("Slide 2 added");
    // The new slide is the tab stop, one Shift+Tab back.
    await page.keyboard.press("Shift+Tab");
    await expect(tiles(page).nth(1)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await expect(said(page)).toHaveText("1 object selected");
  });

  test("Tab reaches the grid after the toolbar", async ({ page }) => {
    await open(page);
    await pill(page, "Move").focus();
    await page.keyboard.press("Tab");
    await expect(pill(page, "Chat")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(pill(page, "Generate")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tiles(page).first()).toBeFocused();
    // The whole listbox is one stop.
    await page.keyboard.press("Tab");
    await expect(add(page)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(pill(page, "Generate")).toBeFocused();
    // The pill still takes the pointer over the grid, and keeps its state between the grid and a slide.
    await pill(page, "Chat").click();
    await tiles(page).first().dblclick();
    await pill(page, "More shapes").click();
    await page.getByRole("menuitem", { name: /^Ellipse/ }).click();
    await page.getByRole("button", { name: "All slides" }).click();
    await expect(pill(page, "Ellipse")).toBeVisible();
  });

  test("a focused tile is not left under the tool pill", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await open(page, Array.from({ length: 15 }, (_, index) => ({ kind: "frame" as const, x: 80, y: 80 + index * 400, w: 640, h: 360, text: `Slide text ${index + 1}`, slide: true })));
    await tiles(page).first().focus();
    const clear = async () => {
      const bar = await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox();
      const box = await grid(page).locator(":focus").boundingBox();
      const stage = await canvasOf(page).boundingBox();
      return Boolean(bar && box && stage && box.y >= stage.y && box.y + box.height <= bar.y);
    };
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press("ArrowRight");
      expect(await clear(), `slide ${step + 2}`).toBe(true);
    }
    await page.keyboard.press("Home");
    expect(await clear()).toBe(true);
  });
});
test.describe("Reorder", () => {
  const names = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
  const deck: Partial<Shape>[] = names.map((name, index) => ({ kind: "frame", x: 80 + index * 700, y: 80, w: 640, h: 360, text: `${name} slide`, slide: true }));
  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tiles = (page: Page) => grid(page).getByRole("option");
  const tile = (page: Page, name: string) => grid(page).getByRole("option", { name: new RegExp(name) });
  const picked = (page: Page) => grid(page).locator('[aria-selected="true"]');
  const said = (page: Page) => page.locator("[data-space-announcer]");
  const bar = (page: Page) => canvasOf(page).locator("[data-drop-bar]");
  const lifted = (page: Page) => grid(page).locator("[data-lifted]");
  const undo = (page: Page) => canvasOf(page).getByRole("group", { name: "History and zoom" }).getByRole("button", { name: "Undo" });
  /** The grid reads this way: each number with its slide. */
  const reads = (page: Page, order: string[]) => expect(tiles(page)).toHaveText(order.map((name, index) => new RegExp(`${index + 1}\\s*${name} slide$`)));

  async function open(page: Page, shapes: Partial<Shape>[] = deck) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await expect(canvasOf(page)).toBeVisible();
    return boardId;
  }

  const boxOf = async (page: Page, name: string) => {
    const box = await tile(page, name).boundingBox();
    if (!box) throw new Error(`No tile for ${name}`);
    return box;
  };

  /** Presses on a tile and carries it over the left or right part of another. The button stays down. */
  async function carry(page: Page, from: string, over: string, side: "left" | "right" = "left") {
    const start = await boxOf(page, from);
    const end = await boxOf(page, over);
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width * (side === "left" ? 0.25 : 0.75), end.y + end.height / 2, { steps: 8 });
  }

  test("drag slide 3 before slide 1 renumbers and is one Undo", async ({ page }) => {
    await open(page);
    await reads(page, names);
    await expect(undo(page)).toBeDisabled();
    await carry(page, "Gamma", "Alpha");
    await expect(lifted(page)).toHaveCount(1);
    await expect(bar(page)).toBeVisible();
    // The bar stands just before the slide it will land before.
    const first = await boxOf(page, "Alpha");
    const mark = await bar(page).boundingBox();
    expect(mark && mark.x + mark.width <= first.x && mark.x > first.x - 12 && Math.abs(mark.height - first.height) < 2).toBe(true);
    // Nothing moves until the button comes up.
    await reads(page, names);
    await page.mouse.up();
    await reads(page, ["Gamma", "Alpha", "Beta", "Delta", "Epsilon", "Zeta"]);
    await expect(bar(page)).toHaveCount(0);
    await expect(lifted(page)).toHaveCount(0);
    await expect(picked(page)).toHaveText([/Gamma/]);
    await expect(said(page)).toHaveText("Slide moved to position 1 of 6");
    await expect(tile(page, "Gamma")).toBeFocused();
    await undo(page).click();
    await reads(page, names);
    await expect(undo(page)).toBeDisabled();

    // After the last slide, and off the grid, which drops nothing.
    await carry(page, "Alpha", "Zeta", "right");
    await page.mouse.up();
    await reads(page, ["Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Alpha"]);
    await undo(page).click();
    await carry(page, "Beta", "Delta");
    await page.mouse.move(8, 8, { steps: 4 });
    await expect(bar(page)).toHaveCount(0);
    await page.mouse.up();
    await reads(page, names);
    await expect(undo(page)).toBeDisabled();
    // A press that travels less than 4 px is a click.
    const box = await boxOf(page, "Delta");
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 42, box.y + 41);
    await expect(lifted(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(picked(page)).toHaveText([/Delta/]);
    // The next click after a drag is a click again, and a double-click still opens.
    await tile(page, "Beta").click();
    await expect(picked(page)).toHaveText([/Beta/]);
    await tile(page, "Beta").dblclick();
    await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
  });

  test("Alt+Up and Alt+Down keep focus on the moved slide", async ({ page }) => {
    await open(page);
    await tile(page, "Gamma").click();
    for (const [key, order, at] of [
      ["Alt+ArrowDown", ["Alpha", "Beta", "Delta", "Gamma", "Epsilon", "Zeta"], 4],
      ["Alt+ArrowDown", ["Alpha", "Beta", "Delta", "Epsilon", "Gamma", "Zeta"], 5],
      ["Alt+ArrowUp", ["Alpha", "Beta", "Delta", "Gamma", "Epsilon", "Zeta"], 4],
    ] as const) {
      await page.keyboard.press(key);
      await reads(page, [...order]);
      await expect(tile(page, "Gamma")).toBeFocused();
      await expect(tile(page, "Gamma")).toHaveAttribute("tabindex", "0");
      await expect(said(page)).toHaveText(`Slide moved to position ${at} of 6`);
    }
    // The focused slide is the one that moves, even when another was selected.
    await page.keyboard.press("Home");
    await expect(tile(page, "Alpha")).toBeFocused();
    await page.keyboard.press("Alt+ArrowDown");
    await reads(page, ["Beta", "Alpha", "Delta", "Gamma", "Epsilon", "Zeta"]);
    await expect(tile(page, "Alpha")).toBeFocused();
    await expect(picked(page)).toHaveText([/Alpha/]);
    // In an open slide the keys do nothing.
    await tile(page, "Alpha").press("Enter");
    await page.keyboard.press("Alt+ArrowDown");
    await page.getByRole("button", { name: "All slides" }).click();
    await reads(page, ["Beta", "Alpha", "Delta", "Gamma", "Epsilon", "Zeta"]);
  });

  test("a slide moved by keyboard stays in view", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await open(page, Array.from({ length: 15 }, (_, index) => ({ kind: "frame" as const, x: 80, y: 80 + index * 400, w: 640, h: 360, text: `Slide text ${index + 1}`, slide: true })));
    const moved = grid(page).getByRole("option", { name: /Slide text 1$/ });
    await moved.focus();
    const clear = async () => {
      const bar = await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox();
      const box = await moved.boundingBox();
      const stage = await canvasOf(page).boundingBox();
      return Boolean(bar && box && stage && box.y >= stage.y && box.y + box.height <= bar.y);
    };
    for (let at = 2; at <= 15; at += 1) {
      await page.keyboard.press("Alt+ArrowDown");
      await expect(said(page)).toHaveText(`Slide moved to position ${at} of 15`);
      await expect(moved).toBeFocused();
      expect(await clear(), `position ${at}`).toBe(true);
    }
  });

  test("two selected slides move together", async ({ page }) => {
    await open(page);
    await tile(page, "Beta").click();
    await tile(page, "Gamma").click({ modifiers: ["Shift"] });
    await page.keyboard.press("Alt+ArrowDown");
    await reads(page, ["Alpha", "Delta", "Beta", "Gamma", "Epsilon", "Zeta"]);
    await expect(picked(page)).toHaveText([/Beta/, /Gamma/]);
    await expect(tile(page, "Gamma")).toBeFocused();
    await expect(said(page)).toHaveText("Slide moved to position 3 of 6");
    // Dragging either of them takes both.
    await carry(page, "Gamma", "Zeta", "right");
    await page.mouse.up();
    await reads(page, ["Alpha", "Delta", "Epsilon", "Zeta", "Beta", "Gamma"]);
    await expect(picked(page)).toHaveText([/Beta/, /Gamma/]);
    await expect(said(page)).toHaveText("Slide moved to position 5 of 6");
    await undo(page).click();
    await reads(page, ["Alpha", "Delta", "Beta", "Gamma", "Epsilon", "Zeta"]);
  });

  test("the first slide says so", async ({ page }) => {
    await open(page);
    await tiles(page).first().focus();
    // Every line the live region puts in the page, repeats included: a screen reader speaks what is added.
    await said(page).evaluate((node) => {
      const heard: string[] = [];
      Object.assign(window, { heard });
      new MutationObserver((records) => {
        for (const record of records) for (const added of record.addedNodes) if (added.textContent) heard.push(added.textContent);
      }).observe(node, { childList: true, subtree: true });
    });
    const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
    await page.keyboard.press("Alt+ArrowUp");
    await expect(said(page)).toHaveText("This is the first slide.");
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(heard).toEqual(["This is the first slide.", "This is the first slide."]);
    await reads(page, names);
    await expect(undo(page)).toBeDisabled();
    await page.keyboard.press("End");
    await page.keyboard.press("Alt+ArrowDown");
    await expect(said(page)).toHaveText("This is the last slide.");
    await reads(page, names);
  });

  test("Esc cancels a drag", async ({ page }) => {
    await open(page);
    await tile(page, "Beta").click();
    await tile(page, "Delta").click({ modifiers: ["Shift"] });
    await carry(page, "Gamma", "Alpha");
    await expect(bar(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar(page)).toHaveCount(0);
    await expect(lifted(page)).toHaveCount(0);
    await page.mouse.up();
    // The order, the selection and the history are as they were.
    await reads(page, names);
    await expect(picked(page)).toHaveText([/Beta/, /Delta/]);
    await expect(undo(page)).toBeDisabled();
    // Esc is the editor's again.
    await page.keyboard.press("Escape");
    await expect(picked(page)).toHaveCount(0);
  });

  test("children and a hidden frame stay put", async ({ page }) => {
    const boardId = await open(page, [
      { kind: "frame", x: 80, y: 80, w: 640, h: 360, slide: true },
      { kind: "text", parentId: "seed-1", x: 20, y: 20, w: 300, h: 60, text: "Alpha slide" },
      { kind: "frame", x: 780, y: 80, w: 640, h: 360, slide: true, hidden: true },
      { x: 20, y: 600 },
      { kind: "frame", x: 1480, y: 80, w: 640, h: 360, slide: true },
      { kind: "text", parentId: "seed-5", x: 20, y: 20, w: 300, h: 60, text: "Beta slide" },
    ]);
    await tile(page, "Beta").click();
    await page.keyboard.press("Alt+ArrowUp");
    await reads(page, ["Beta", "Alpha"]);
    const stored = async () => {
      const { board } = (await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board };
      return board.shapes.map((shape) => [shape.id, shape.parentId ?? "", shape.x, shape.y]);
    };
    // Only the two visible frames traded places in the list.
    await expect.poll(stored).toEqual([
      ["seed-5", "", 1480, 80],
      ["seed-2", "seed-1", 20, 20],
      ["seed-3", "", 780, 80],
      ["seed-4", "", 20, 600],
      ["seed-1", "", 80, 80],
      ["seed-6", "seed-5", 20, 20],
    ]);
  });

  test("a reload shows the new order", async ({ page }) => {
    const boardId = await open(page);
    await carry(page, "Zeta", "Alpha");
    await page.mouse.up();
    const order = ["Zeta", "Alpha", "Beta", "Gamma", "Delta", "Epsilon"];
    await reads(page, order);
    await expect
      .poll(async () => {
        const { board } = (await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board };
        return board.shapes.find((shape) => shape.kind === "frame")?.id;
      })
      .toBe("seed-6");
    await page.reload();
    await reads(page, order);
  });

  test("a phone does not drag", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page);
    const start = await boxOf(page, "Beta");
    await page.mouse.move(start.x + 40, start.y + 40);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y - 100, { steps: 6 });
    await expect(lifted(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await page.mouse.up();
    await reads(page, names);
  });
});
test.describe("Present", () => {
  const names = ["Alpha", "Beta", "Hook", "Delta", "Epsilon", "Zeta"];
  const deck: Partial<Shape>[] = names.map((name, index) => ({ kind: "frame", x: 80 + index * 700, y: 80, w: 640, h: 360, text: name, slide: true }));
  const NO_SLIDES = "No slides to present";
  const REVIEW = "Draft-AI, teacher review required.";

  const button = (page: Page) => page.getByRole("button", { name: "Present", exact: true });
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Present" });
  const counter = (page: Page) => dialog(page).locator("[data-present-counter]");
  const onScreen = (page: Page) => dialog(page).locator("[data-slide-face]");
  const exit = (page: Page) => dialog(page).getByRole("button", { name: "Exit" });
  const previous = (page: Page) => dialog(page).getByRole("button", { name: "Previous slide" });
  const next = (page: Page) => dialog(page).getByRole("button", { name: "Next slide" });
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tile = (page: Page, name: string) => grid(page).getByRole("option", { name: new RegExp(name) });
  const picked = (page: Page) => grid(page).locator('[aria-selected="true"]');
  const fullscreen = (page: Page) => page.evaluate(() => (window as unknown as { fs: { asked: number; left: number; on: boolean } }).fs);

  // The real full screen API is never called: the stub records the request and fires the same event.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const fs = { asked: 0, left: 0, on: false };
      Object.assign(window, { fs });
      let element: Element | null = null;
      const change = (to: Element | null) => {
        element = to;
        fs.on = to !== null;
        document.dispatchEvent(new Event("fullscreenchange"));
        return Promise.resolve();
      };
      Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => element });
      Element.prototype.requestFullscreen = function () {
        fs.asked += 1;
        return change(this);
      };
      document.exitFullscreen = () => {
        fs.left += 1;
        return change(null);
      };
    });
  });

  async function open(page: Page, shapes: Partial<Shape>[] = deck, mode: "slides" | "freeform" = "slides") {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return boardId;
  }

  async function at(page: Page, number: number, of = names.length) {
    await expect(counter(page)).toHaveText(`${number} / ${of}`);
  }

  test("Present walks every slide in order with the arrow keys and Esc returns to the same slide", async ({ page }) => {
    await open(page);
    await button(page).click();
    await expect(dialog(page)).toHaveAttribute("aria-modal", "true");
    expect(await dialog(page).evaluate((node) => node.contains(document.activeElement))).toBe(true);
    expect((await fullscreen(page)).on).toBe(true);
    for (const [index, name] of names.entries()) {
      await at(page, index + 1);
      await expect(onScreen(page)).toHaveText(name);
      await page.keyboard.press("ArrowRight");
    }
    // No wrap at the end.
    await at(page, 6);
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowLeft");
    await at(page, 3);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect((await fullscreen(page)).on).toBe(false);
    await expect(picked(page)).toHaveText([/Hook/]);
    await expect(button(page)).toBeFocused();

    // It starts at the selected slide, and the Exit button returns the same way.
    await button(page).click();
    await at(page, 3);
    await next(page).click();
    await at(page, 4);
    await exit(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(picked(page)).toHaveText([/Delta/]);

    // From a tile by its key, focus comes back to the tile of the slide that was on screen.
    await tile(page, "Beta").click();
    await page.keyboard.press("ControlOrMeta+Alt+Enter");
    await at(page, 2);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(tile(page, "Hook")).toBeFocused();
    await expect(picked(page)).toHaveText([/Hook/]);
  });

  test("Esc keeps the shown slide after the window crosses 767 px", async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 });
    await open(page);
    await button(page).click();
    await at(page, 1);
    await page.keyboard.press("ArrowRight");
    await page.setViewportSize({ width: 1280, height: 900 });
    // The editor behind has taken its keys back once it offers Generate again.
    await expect(page.locator('button[title^="Generate."]')).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(picked(page)).toHaveText([/Beta/]);
  });

  test("from an open slide and from Freeform it returns to the shown slide", async ({ page }) => {
    await open(page);
    await tile(page, "Delta").dblclick();
    await button(page).click();
    await at(page, 4);
    await page.keyboard.press("Escape");
    // The same slide stays open.
    await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
    await button(page).click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(picked(page)).toHaveText([/Epsilon/]);

    await page.getByRole("group", { name: "Board mode" }).getByRole("button", { name: "freeform" }).click();
    await button(page).click();
    await at(page, 5);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Canvas" }).locator('[data-selected="true"]')).toHaveAttribute("data-shape-id", "seed-4");
  });

  test("Space, Home and End", async ({ page }) => {
    await open(page);
    await button(page).click();
    await page.keyboard.press("Space");
    await at(page, 2);
    await page.keyboard.press("End");
    await at(page, 6);
    await page.keyboard.press("Space");
    await at(page, 6);
    await expect(next(page)).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Home");
    await at(page, 1);
    await page.keyboard.press("ArrowLeft");
    await at(page, 1);
    await expect(previous(page)).toHaveAttribute("aria-disabled", "true");
    // Space on a focused button is that button's own key.
    await page.keyboard.press("End");
    await previous(page).focus();
    await page.keyboard.press("Space");
    await at(page, 5);
    await exit(page).focus();
    await page.keyboard.press("Space");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("3 / 6 and 50%", async ({ page }) => {
    await open(page);
    await button(page).click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(counter(page)).toHaveText("3 / 6");
    const bar = dialog(page).locator("[data-present-progress]");
    await expect.poll(() => bar.evaluate((node) => node.getBoundingClientRect().width / (node.parentElement?.getBoundingClientRect().width ?? 1))).toBeCloseTo(0.5, 2);
  });

  test("a screen reader hears Slide 3 of 6, Hook", async ({ page }) => {
    await open(page);
    await button(page).click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(dialog(page).locator('[aria-live="polite"]')).toHaveText("Slide 3 of 6, Hook");
  });

  test("leaving full screen exits like Esc", async ({ page }) => {
    await open(page);
    await button(page).click();
    await page.keyboard.press("ArrowRight");
    await at(page, 2);
    await page.evaluate(() => document.exitFullscreen());
    await expect(dialog(page)).toHaveCount(0);
    await expect(picked(page)).toHaveText([/Beta/]);
    await expect(button(page)).toBeFocused();
  });

  test("editor keys do nothing while presenting", async ({ page }) => {
    const boardId = await open(page);
    const title = page.getByRole("textbox", { name: "Board title" });
    await title.fill("Unsaved name");
    await title.blur();
    const stored = async () => ((await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board }).board;
    await expect.poll(async () => (await stored()).title).toBe("Unsaved name");
    const before = (await stored()).shapes;
    await tile(page, "Beta").click();
    await button(page).click();
    for (const key of ["Delete", "Backspace", "ControlOrMeta+d", "ControlOrMeta+z", "ControlOrMeta+a", "ControlOrMeta+s", "ControlOrMeta+k", "ControlOrMeta+Shift+o", "Alt+ArrowDown", "Shift+F10", "?", "t", "Enter"]) {
      await page.keyboard.press(key);
    }
    await at(page, 2);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    expect(page.url()).toContain(`/space/${boardId}`);
    await page.keyboard.press("Escape");
    await expect(grid(page).getByRole("option")).toHaveCount(6);
    await expect(picked(page)).toHaveText([/Beta/]);
    await expect(title).toHaveValue("Unsaved name");
    await expect(page.getByText("Edits since last save")).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Move", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect((await stored()).shapes).toEqual(before);
  });

  test("a hidden slide is skipped", async ({ page }) => {
    await open(page, deck.map((shape, index) => (index === 1 ? { ...shape, hidden: true } : shape)));
    await button(page).click();
    await at(page, 1, 5);
    await page.keyboard.press("ArrowRight");
    await expect(onScreen(page)).toHaveText("Hook");
    await expect(dialog(page).getByText("Beta")).toHaveCount(0);
  });

  test("one slide", async ({ page }) => {
    await open(page, deck.slice(0, 1));
    await button(page).click();
    await at(page, 1, 1);
    for (const key of ["ArrowRight", "ArrowLeft", "Space", "End", "Home"]) await page.keyboard.press(key);
    await at(page, 1, 1);
    await expect(previous(page)).toHaveAttribute("aria-disabled", "true");
    await expect(next(page)).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(picked(page)).toHaveText([/Alpha/]);
  });

  test("an A4 slide is letterboxed", async ({ page }) => {
    await open(page, [{ kind: "frame", x: 80, y: 80, w: 595, h: 842, text: "A4 page", slide: true }]);
    await button(page).click();
    const stage = dialog(page).locator("[data-present-slide]");
    const face = stage.locator("[data-slide-face] > div");
    await expect
      .poll(async () => {
        const outer = await stage.boundingBox();
        const inner = await face.boundingBox();
        if (!outer || !inner) return null;
        return {
          page: Math.abs(inner.width / inner.height - 595 / 842) < 0.01,
          tall: Math.abs(inner.height - outer.height) < 1,
          centered: Math.abs(inner.x + inner.width / 2 - (outer.x + outer.width / 2)) < 1,
          bars: inner.x - outer.x > 100,
        };
      })
      .toEqual({ page: true, tall: true, centered: true, bars: true });
  });

  test("a drafted unsaved slide wears the watermark and Save removes it", async ({ page }) => {
    await open(page, deck.slice(0, 2));
    await page.getByLabel("Agent prompt").fill("Gamma slide");
    await page.getByRole("button", { name: "Draft section" }).click();
    await expect(tile(page, "Gamma slide")).toBeVisible();
    await button(page).click();
    await page.keyboard.press("Home");
    await expect(dialog(page).getByText(REVIEW)).toHaveCount(0);
    await page.keyboard.press("End");
    await expect(dialog(page).getByText(REVIEW)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(grid(page).getByText("Draft-AI")).toHaveCount(0);
    await button(page).click();
    await expect(onScreen(page)).toHaveText("Gamma slide");
    await expect(dialog(page).getByText(REVIEW)).toHaveCount(0);
  });

  test("no slides: Present is disabled", async ({ page }) => {
    await open(page, [{ x: 10, y: 20 }]);
    await expect(button(page)).toBeDisabled();
    await expect(button(page)).toHaveAttribute("title", NO_SLIDES);
    await page.keyboard.press("ControlOrMeta+Alt+Enter");
    await expect(dialog(page)).toHaveCount(0);
  });

  test.describe("375", () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test("375: 44 px controls", async ({ page }) => {
      await open(page);
      await button(page).tap();
      await at(page, 1);
      for (const control of [previous(page), next(page), exit(page)]) {
        const box = await control.boundingBox();
        expect(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 375).toBeTruthy();
      }
      await next(page).tap();
      await at(page, 2);
      await expect.poll(async () => (await dialog(page).locator("[data-slide-face]").boundingBox())?.width ?? 0).toBeCloseTo(375, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await exit(page).tap();
      await expect(picked(page)).toHaveText([/Beta/]);
    });
  });

  test("Present has no serious axe violation", async ({ page }) => {
    await open(page);
    await button(page).click();
    await page.keyboard.press("ArrowRight");
    await at(page, 2);
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "present" });
  });
});
test.describe("Frame presets", () => {
  const SIZES = ["Slide 16:9", "A4 portrait", "Letter"];
  const FRAME_TOOL = "Frames are slides. Add a slide from the grid.";
  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const pill = (page: Page, name: string) => page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name, exact: true });
  const caret = (page: Page) => pill(page, "Frame sizes");
  const menu = (page: Page) => page.getByRole("menu", { name: "Frame sizes" });
  const cluster = (page: Page) => canvasOf(page).getByRole("group", { name: "History and zoom" });
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const size = async (page: Page) => [await inspector(page).getByLabel("Width").inputValue(), await inspector(page).getByLabel("Height").inputValue()];

  async function open(page: Page, shapes: Partial<Shape>[] = [{ x: 0, y: 0 }]) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes);
    await page.goto(`/space/${boardId}`);
    await expect(canvasOf(page).locator('[data-shape-id="seed-1"]')).toBeVisible();
  }

  async function pick(page: Page, name: string) {
    await caret(page).click();
    await menu(page).getByRole("menuitem", { name, exact: true }).click();
    await expect(menu(page)).toBeHidden();
    await expect(canvasOf(page)).toHaveAttribute("data-tool", "frame");
  }

  /** A frame grows right and down from the press, so a later press goes further left to land on empty canvas. */
  async function clickCanvas(page: Page, left = 0) {
    const stage = await canvasOf(page).boundingBox();
    if (!stage) throw new Error("No canvas box");
    await page.mouse.click(stage.x + stage.width - 200 - left, stage.y + 200);
    await expect(canvasOf(page)).toHaveAttribute("data-tool", "select");
  }

  test("the caret lists three sizes, and picking one arms Frame", async ({ page }) => {
    await open(page);
    await expect(caret(page)).toHaveAttribute("title", "Frame sizes");
    await caret(page).click();
    await expect(menu(page).getByRole("menuitem")).toHaveText(SIZES);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(caret(page)).toBeFocused();
    await expect(canvasOf(page)).toHaveAttribute("data-tool", "select");
    await pick(page, "A4 portrait");
    await expect(pill(page, "Frame")).toHaveAttribute("aria-pressed", "true");
  });

  test("a click places the picked size, and the inspector names it", async ({ page }) => {
    await open(page);
    for (const [name, w, h, left] of [["A4 portrait", "595", "842", 0], ["Letter", "612", "792", 150], ["Slide 16:9", "640", "360", 300]] as const) {
      await pick(page, name);
      await clickCanvas(page, left);
      await expect.poll(() => size(page)).toEqual([w, h]);
      await expect(inspector(page).getByText(name, { exact: true })).toBeVisible();
    }
    const width = inspector(page).getByLabel("Width");
    await width.fill("641");
    await expect(inspector(page).getByText("Slide 16:9", { exact: true })).toHaveCount(0);
  });

  test("F and Enter place the last picked size", async ({ page }) => {
    await open(page);
    await pick(page, "Letter");
    await clickCanvas(page);
    // A frame and its text part both carry the words.
    const made = canvasOf(page).locator("[data-shape-id]").filter({ hasText: "New frame" });
    await expect(made).toHaveCount(2);
    await canvasOf(page).focus();
    await page.keyboard.press("f");
    await page.keyboard.press("Enter");
    await expect(made).toHaveCount(4);
    await expect.poll(() => size(page)).toEqual(["612", "792"]);
  });

  test("Add slide after picking A4 makes an A4 slide", async ({ page }) => {
    await open(page);
    await pick(page, "A4 portrait");
    const mode = page.getByRole("group", { name: "Board mode" });
    await mode.getByRole("button", { name: "Slides" }).click();
    await canvasOf(page).getByRole("button", { name: "Add slide" }).click();
    await expect(page.getByRole("listbox", { name: "Slides" }).getByRole("option")).toHaveCount(1);
    await expect.poll(() => size(page)).toEqual(["595", "842"]);
    await expect(inspector(page).getByText("A4 portrait", { exact: true })).toBeVisible();
  });

  test("the caret is off with Frame, in the grid and in an open slide", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [{ kind: "frame", w: 640, h: 360, text: "Alpha slide", slide: true }], { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    await expect(caret(page)).toBeDisabled();
    await expect(caret(page)).toHaveAttribute("title", "Open a slide to add to it.");
    await page.getByRole("listbox", { name: "Slides" }).getByRole("option", { name: /Alpha/ }).dblclick();
    await expect(caret(page)).toBeDisabled();
    await expect(caret(page)).toHaveAttribute("title", FRAME_TOOL);
  });

  // The canvas is the window minus 616, and the cluster needs 821 to stay beside the pill.
  for (const [width, lifted] of [[1436, true], [1437, false], [1440, false]] as const) {
    test(`the cluster is ${lifted ? "lifted above" : "beside"} the pill at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      const pillBox = await page.getByRole("toolbar", { name: "Canvas tools" }).boundingBox();
      const box = await cluster(page).boundingBox();
      if (!pillBox || !box) throw new Error("No boxes");
      if (lifted) expect(pillBox.y - (box.y + box.height)).toBeGreaterThanOrEqual(8);
      else {
        expect(box.y + box.height).toBeGreaterThan(pillBox.y);
        expect(box.x - (pillBox.x + pillBox.width)).toBeGreaterThanOrEqual(8);
      }
    });
  }
});
test.describe("Space home", () => {
  const NOT_READ = "Not read. This version drafts a sample.";
  const REFUSED = "Choose a PDF or DOCX under 20 MB.";
  const NO_READ = "Sample draft. No file was read. Teacher review required.";
  const CHIPS = ["Plan a 45-minute lesson on figurative language", "Slides for a syllabus overview", "Exit ticket on a short reading", "Rubric for a persuasive essay"];
  const TEMPLATES = ["45-minute lesson plan", "Syllabus outline", "Exit ticket", "16:9 slide deck", "Blank board"];

  const box = (page: Page) => page.getByRole("textbox", { name: "What should the board hold?" });
  const make = (page: Page) => page.getByRole("button", { name: "Make a board" });
  const attach = (page: Page) => page.getByRole("button", { name: "Attach PDF or DOCX" });
  const remove = (page: Page) => page.getByRole("button", { name: "Remove attachment" });
  const picker = (page: Page) => page.locator('input[type="file"]');
  const templatesRegion = (page: Page) => page.getByRole("region", { name: "Start from a template" });
  const template = (page: Page, name: string) => templatesRegion(page).getByRole("button", { name: new RegExp(`^${name}`) });
  const cards = (page: Page) => page.getByRole("region", { name: "Recent boards" }).getByRole("link");
  const card = (page: Page, title: string) => cards(page).filter({ has: page.getByText(title, { exact: true }) });
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const file = (name: string, size = 2048) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.alloc(size) });
  const post = async (page: Page, data: object) => {
    const made = await page.request.post("/api/harness/boards", { data });
    expect(made.ok()).toBeTruthy();
    return ((await made.json()) as { boardId: string }).boardId;
  };

  test.beforeEach(async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space");
    await expect(cards(page).first()).toBeVisible();
  });

  test("a chip fills the box and focuses it", async ({ page }) => {
    for (const text of CHIPS) {
      await page.getByRole("button", { name: text, exact: true }).click();
      await expect(box(page)).toHaveValue(text);
      await expect(box(page)).toBeFocused();
    }
    await expect(make(page)).toBeEnabled();
  });

  test("an attached file is named, sized, marked not read, and can be removed", async ({ page }) => {
    await expect(picker(page)).toHaveAttribute("accept", ".pdf,.docx");
    const chooser = page.waitForEvent("filechooser");
    await attach(page).click();
    await (await chooser).setFiles(file("sample-lesson.pdf"));
    await expect(page.getByText(NOT_READ, { exact: true })).toBeVisible();
    await expect(page.getByText("sample-lesson.pdf", { exact: true })).toBeVisible();
    await expect(page.getByText("2 KB", { exact: true })).toBeVisible();
    await remove(page).click();
    await expect(page.getByText(NOT_READ)).toHaveCount(0);
    await expect(attach(page)).toBeFocused();
    // The same file can be picked again after removing it, and the extension is not case sensitive.
    await picker(page).setInputFiles(file("sample-lesson.pdf"));
    await expect(page.getByText(NOT_READ, { exact: true })).toBeVisible();
    await picker(page).setInputFiles(file("SAMPLE-OUTLINE.DOCX", 3 * 1024 * 1024));
    await expect(page.getByText("SAMPLE-OUTLINE.DOCX", { exact: true })).toBeVisible();
    await expect(page.getByText("3.0 MB", { exact: true })).toBeVisible();
  });

  test("a 30 MB file and a .txt are refused", async ({ page }) => {
    for (const bad of [file("sample-scan.pdf", 30 * 1024 * 1024), file("sample-notes.txt")]) {
      await picker(page).setInputFiles(bad);
      await expect(page.getByRole("alert").filter({ hasText: REFUSED })).toHaveText(REFUSED);
      await expect(page.getByText(NOT_READ)).toHaveCount(0);
      await expect(remove(page)).toHaveCount(0);
    }
    await picker(page).setInputFiles(file("sample-lesson.pdf"));
    await expect(page.getByText(REFUSED)).toHaveCount(0);
  });

  test("the request after Attach has no file name or bytes, and the board's log says no file was read", async ({ page }) => {
    await picker(page).setInputFiles({ name: "sample-lesson.pdf", mimeType: "application/pdf", buffer: Buffer.from("SAMPLE-BYTES") });
    await box(page).fill("A short lesson.");
    const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/harness/boards"));
    await make(page).click();
    const request = await sent;
    expect(request.postDataJSON()).toEqual({ title: "A short lesson.", prompt: "A short lesson.", attached: true });
    expect(request.postData()).not.toMatch(/sample-lesson|SAMPLE-BYTES|pdf/i);
    await expect(page.getByText(NO_READ, { exact: true })).toBeVisible();
  });

  test("Cmd+Enter and Ctrl+Enter create a board, and Enter alone does not", async ({ page }) => {
    await box(page).fill("First line");
    await box(page).press("Enter");
    await expect(box(page)).toHaveValue("First line\n");
    await box(page).press("Meta+Enter");
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue(/First line/);
    await page.goto("/space");
    await box(page).fill("Second board");
    await box(page).press("Control+Enter");
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue("Second board");
  });

  test("five template cards and the frame sizes", async ({ page }) => {
    await expect(templatesRegion(page).getByRole("button")).toHaveText(["45-minute lesson planHook, teach, practice, exit", "Syllabus outlineUnits, weeks, assessments", "Exit ticketThree quick checks", "16:9 slide deckTitle plus six slides", "Blank boardStart from nothing"]);
    await expect(templatesRegion(page).getByText("Frame sizes: 16:9, A4, Letter", { exact: true })).toBeVisible();
  });

  test("the Exit ticket card opens 4 slides in the grid", async ({ page }) => {
    const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/harness/boards"));
    await template(page, "Exit ticket").click();
    expect((await sent).postDataJSON()).toEqual({ templateId: "exit-ticket" });
    await expect(grid(page).getByRole("option")).toHaveCount(4);
    await expect(grid(page).getByRole("option").first()).toHaveAccessibleName("1 Exit ticket");
  });

  test("the Blank board card shows the empty grid", async ({ page }) => {
    await template(page, "Blank board").click();
    const canvas = page.getByRole("region", { name: "Canvas" });
    await expect(canvas.getByText("No slides yet.", { exact: true })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add slide" })).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);
  });

  test("recent boards are newest first, with thumbnail text, counts and dates", async ({ page }) => {
    await post(page, { templateId: "exit-ticket", title: "Sample ticket" });
    await post(page, { prompt: "Sample prompt", title: "Sample prompt" });
    await post(page, { templateId: "blank" });
    await page.reload();
    await expect(page.getByRole("heading", { level: 2, name: "Recent boards" })).toBeVisible();
    await expect(cards(page)).toHaveText([/Blank board/, /Sample prompt/, /Sample ticket/, /Show, don't tell/]);
    await expect(card(page, "Sample ticket").locator("[data-slide-thumb]").getByText("Name and date.")).toBeVisible();
    await expect(card(page, "Sample ticket")).toContainText("Exit ticket template, 4 slides");
    await expect(card(page, "Sample ticket")).toContainText("just now");
    await expect(card(page, "Sample prompt").getByText("1 slide", { exact: true })).toBeVisible();
    await expect(card(page, "Show, don't tell").getByText("10 slides", { exact: true })).toBeVisible();
    // A board with no slide shows an empty outline in the thumbnail's place.
    const empty = card(page, "Blank board");
    await expect(empty).toContainText("Blank board template, 0 slides");
    await expect(empty.locator("[data-slide-thumb]")).toHaveCount(0);
    await expect(empty.locator("[data-empty-thumb]")).toBeVisible();
    await expect(cards(page).getByText("Draft-AI")).toHaveCount(0);
    // A click on the thumbnail opens the board: the card is one link and holds nothing else to press.
    await expect(cards(page).locator("a, button, input, textarea, [tabindex]")).toHaveCount(0);
    await card(page, "Sample ticket").locator("[data-slide-thumb]").click();
    await expect(page.getByRole("textbox", { name: "Board title" })).toHaveValue("Sample ticket");
  });

  test("at most 12 recent boards", async ({ page }) => {
    for (let index = 1; index <= 13; index++) await post(page, { templateId: "blank", title: `Sample ${index}` });
    await page.reload();
    await expect(cards(page)).toHaveCount(12);
    await expect(cards(page).first()).toContainText("Sample 13");
    await expect(cards(page).last()).toContainText("Sample 2");
  });

  test("No boards yet", async ({ page }) => {
    await page.route("**/api/harness/boards", (route) => route.fulfill({ json: { boards: [] } }));
    await page.reload();
    await expect(page.getByRole("heading", { name: "No boards yet" })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });

  test("Draft-AI shows on the card, even when the board is left before the autosave lands, and clears on Save", async ({ page }) => {
    const boardId = await seedBoard(page, [{ kind: "frame", x: 80, y: 80, w: 640, h: 360, text: "Alpha slide", slide: true }], { mode: "slides", title: "Sample deck" });
    await page.goto(`/space/${boardId}`);
    // The save is held until the home has read the boards, so that read cannot hold the draft.
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    await page.route(`**/api/harness/boards/${boardId}`, async (route) => {
      if (route.request().method() === "PUT") await held;
      await route.continue();
    });
    await page.getByLabel("Agent prompt").fill("Gamma slide");
    await page.getByRole("button", { name: "Draft section" }).click();
    await expect(grid(page).getByRole("option")).toHaveCount(2);
    await page.getByRole("link", { name: "Space", exact: true }).first().click();
    await expect(card(page, "Sample deck")).toContainText("1 slide");
    release();
    await expect(card(page, "Sample deck")).toContainText("2 slides");
    await expect(card(page, "Sample deck").getByText("Draft-AI", { exact: true })).toBeVisible();
    await card(page, "Sample deck").click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(grid(page).getByText("Draft-AI")).toHaveCount(0);
    await page.getByRole("link", { name: "Space", exact: true }).first().click();
    await expect(card(page, "Sample deck")).toContainText("2 slides");
    await expect(card(page, "Sample deck").getByText("Draft-AI")).toHaveCount(0);
  });

  test("Tab goes composer, Attach, Make a board, chips, templates, boards", async ({ page }) => {
    await box(page).fill("A short lesson.");
    const stops = [attach(page), make(page), ...CHIPS.map((text) => page.getByRole("button", { name: text, exact: true })), ...TEMPLATES.map((name) => template(page, name)), cards(page).first()];
    for (const stop of stops) {
      await page.keyboard.press("Tab");
      await expect(stop).toBeFocused();
    }
  });

  test("375 has no overflow", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await post(page, { templateId: "exit-ticket", title: "SampleBoardTitleThatIsVeryLongAndHasNoSpacesAtAllInIt" });
    await page.reload();
    await expect(cards(page).first()).toBeVisible();
    await picker(page).setInputFiles(file("sample-lesson-with-a-very-long-name-that-has-no-spaces-anywhere-in-it.pdf"));
    await expect(page.getByText(NOT_READ)).toBeVisible();
    expect(await noOverflow(page)).toEqual([]);
    await picker(page).setInputFiles(file("sample-notes.txt"));
    await expect(page.getByText(REFUSED)).toBeVisible();
    expect(await noOverflow(page)).toEqual([]);
  });

  test("Space home has no serious axe violation", async ({ page }) => {
    await box(page).fill("A short lesson.");
    await picker(page).setInputFiles(file("sample-lesson.pdf"));
    await picker(page).setInputFiles(file("sample-notes.txt"));
    await expect(page.getByText(REFUSED)).toBeVisible();
    expectKnown(await audit(page), { page: "space", theme: "light", state: "home-attachments" });
  });
});
test.describe("Library citation", () => {
  const ECO = "Grade 7 Ecosystems (sample)";
  const CHIP = `${ECO}, p. 1`;
  const HREF = "/library/doc-ecosystems#doc-page-1";
  const source = { docId: "doc-ecosystems", title: ECO, page: 1 };
  const slide: Partial<Shape> = { kind: "frame", x: 80, y: 80, w: 640, h: 360, text: "Alpha slide", slide: true };
  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const panel = (page: Page) => page.locator("section").filter({ has: page.getByRole("tablist", { name: "Side panel" }) });
  const card = (page: Page, title = ECO) => panel(page).getByRole("button", { name: title });
  const tiles = (page: Page) => page.getByRole("listbox", { name: "Slides" }).getByRole("option");
  const chip = (page: Page) => canvasOf(page).getByRole("link", { name: CHIP, exact: true });
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  const undo = (page: Page) => canvasOf(page).getByRole("group", { name: "History and zoom" }).getByRole("button", { name: "Undo", exact: true });
  const read = async (page: Page, id: string) => ((await (await page.request.get(`/api/harness/boards/${id}`)).json()) as { board: Board }).board;
  const cited = async (page: Page, id: string) => (await read(page, id)).shapes.filter((shape) => shape.cite);

  async function open(page: Page, shapes: Partial<Shape>[], mode: "slides" | "freeform" = "slides") {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return boardId;
  }

  const library = (page: Page) => page.getByRole("tab", { name: "Library" }).click();

  async function openFirstSlide(page: Page) {
    await tiles(page).first().dblclick();
    await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
  }

  test("only approved documents are listed", async ({ page }) => {
    await open(page, [slide]);
    await library(page);
    await expect(card(page)).toBeVisible();
    await expect(card(page, "Attendance memo 2025 (sample)")).toBeVisible();
    await expect(panel(page).getByText("Attendance memo 2024 (sample)")).toHaveCount(0);
    await expect(panel(page).getByText("No approved documents yet.")).toHaveCount(0);
  });

  test("with none approved the tab says so", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(page, [slide], { mode: "slides" });
    await page.route(`**/api/harness/boards/${boardId}`, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const body = (await response.json()) as { documents: { status: string }[] };
      await route.fulfill({ response, json: { ...body, documents: body.documents.map((doc) => ({ ...doc, status: "pending" })) } });
    });
    await page.goto(`/space/${boardId}`);
    await library(page);
    await expect(panel(page).getByText("No approved documents yet.", { exact: true })).toBeVisible();
    await expect(panel(page).getByRole("listitem")).toHaveCount(0);
  });

  test("a drop onto an open slide makes a chip whose link opens the document", async ({ page }) => {
    const id = await open(page, [slide]);
    await openFirstSlide(page);
    await library(page);
    await card(page).dragTo(canvasOf(page).locator('[data-shape-id="seed-1"]'), { targetPosition: { x: 60, y: 60 } });
    await expect(chip(page)).toHaveAttribute("href", HREF);
    await expect(chip(page)).toHaveAttribute("target", "_blank");
    await expect(chip(page)).toHaveAttribute("rel", "noopener");
    await expect.poll(async () => (await cited(page, id)).map((shape) => [shape.kind, shape.parentId, shape.cite])).toEqual([["text", "seed-1", source]]);

    // The chip sits at the bottom left of its shape, 24 board pixels high.
    const place = await chip(page).evaluate((node) => {
      const box = node.closest<HTMLElement>("[data-shape-id]");
      const wrap = node.parentElement;
      if (!box || !wrap || !(node instanceof HTMLElement)) return null;
      return { height: node.offsetHeight, left: wrap.offsetLeft + node.offsetLeft, below: box.clientHeight - wrap.offsetTop - node.offsetTop - node.offsetHeight };
    });
    expect(place).toEqual({ height: 24, left: 4, below: 4 });

    const [opened] = await Promise.all([page.context().waitForEvent("page"), chip(page).click()]);
    await opened.waitForLoadState();
    expect(new URL(opened.url()).pathname + new URL(opened.url()).hash).toBe(HREF);
    await expect(opened.getByRole("heading", { name: ECO }).first()).toBeVisible();
    await expect(opened.locator("#doc-page-1")).toBeVisible();
    await opened.close();
    await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
  });

  test("a drop and a click in the grid each add a slide", async ({ page }) => {
    const id = await open(page, [slide]);
    await library(page);
    await card(page).dragTo(page.getByRole("listbox", { name: "Slides" }));
    await expect(tiles(page)).toHaveCount(2);
    await card(page, "Sample Lab Safety").click();
    await expect(tiles(page)).toHaveCount(3);
    await expect(tiles(page).nth(1)).toContainText(CHIP);
    await expect(tiles(page).nth(2)).toContainText("Sample Lab Safety, p. 1");
    // A tile draws the chip as words, never as a link.
    await expect(canvasOf(page).locator("a[href]")).toHaveCount(0);
    await expect.poll(async () => (await cited(page, id)).map((shape) => [shape.kind, shape.parentId, shape.cite?.docId])).toEqual([
      ["frame", undefined, "doc-ecosystems"],
      ["frame", undefined, "doc-safety"],
    ]);
  });

  test("in Freeform a drop and a click each add a frame with the title", async ({ page }) => {
    const id = await open(page, [{ x: 0, y: 0 }], "freeform");
    await library(page);
    await card(page).click();
    await expect(chip(page)).toHaveCount(1);
    await card(page, "Sample Lab Safety").dragTo(canvasOf(page), { targetPosition: { x: 500, y: 400 } });
    await expect(canvasOf(page).getByRole("link", { name: "Sample Lab Safety, p. 1" })).toHaveCount(1);
    await expect.poll(async () => (await cited(page, id)).map((shape) => [shape.kind, shape.parentId, shape.cite?.docId])).toEqual([
      ["frame", undefined, "doc-ecosystems"],
      ["frame", undefined, "doc-safety"],
    ]);
  });

  /** A drag that no Library card made: any id and title in the document type, beside its plain text. */
  async function dropForeign(page: Page, target: Locator, id: string, words: string) {
    const dataTransfer = await page.evaluateHandle(
      ([raw, text]) => {
        const data = new DataTransfer();
        data.setData("application/x-space-doc", raw);
        data.setData("text/plain", text);
        return data;
      },
      // The id is escaped in the JSON, so a lone surrogate reaches the page as one.
      [JSON.stringify({ id, title: "Forged title" }), words] as const,
    );
    await target.dispatchEvent("drop", { dataTransfer, clientX: 600, clientY: 300 });
  }

  const foreign = [
    ["doc-nope", "Unknown words"],
    ["doc-attendance-old", "Superseded words"],
    ["\ud800", "Surrogate words"],
  ] as const;

  for (const [where, mode] of [["canvas", "freeform"], ["grid", "slides"]] as const) {
    test(`a foreign drag onto the ${where} makes no chip, only its plain text`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const id = await open(page, [slide], mode);
      const target = where === "grid" ? page.getByRole("listbox", { name: "Slides" }) : canvasOf(page).locator(".dots");
      for (const [docId, words] of foreign) await dropForeign(page, target, docId, words);
      await expect.poll(async () => (await read(page, id)).shapes.map((shape) => shape.text).filter((text) => text.endsWith("words"))).toEqual(foreign.map(([, words]) => words));
      expect(await cited(page, id)).toEqual([]);
      await expect(canvasOf(page).locator("[data-cite-chip]")).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test(`a drop onto the ${where} takes the title from the library, not from the drag`, async ({ page }) => {
      const id = await open(page, [slide], mode);
      await dropForeign(page, where === "grid" ? page.getByRole("listbox", { name: "Slides" }) : canvasOf(page).locator(".dots"), "doc-ecosystems", "Forged words");
      await expect.poll(async () => (await cited(page, id)).map((shape) => shape.cite)).toEqual([source]);
      await expect(canvasOf(page).locator("[data-cite-chip]")).toHaveText(CHIP);
      await expect(canvasOf(page).getByText("Forged")).toHaveCount(0);
    });
  }

  test("pressing the chip neither moves, selects nor adds anything", async ({ page }) => {
    const id = await open(page, [slide, { kind: "text", parentId: "seed-1", x: 100, y: 100, w: 300, h: 100, text: "Cited words", cite: source }]);
    await openFirstSlide(page);
    const before = await read(page, id);
    const box = await chip(page).boundingBox();
    if (!box) throw new Error("No chip box");
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const pages: Page[] = [];
    page.context().on("page", (opened) => pages.push(opened));

    await dragBy(page, from, { x: from.x + 80, y: from.y - 60 });
    await expect(canvasOf(page).locator('[data-shape-id="seed-2"]')).not.toHaveAttribute("data-selected", "true");

    // With a tool armed a click still follows the link, and puts nothing on the slide.
    await page.keyboard.press("r");
    await expect(canvasOf(page)).toHaveAttribute("data-tool", "rect");
    await chip(page).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => pages.length).toBe(1);
    await chip(page).click();
    await expect.poll(() => pages.length).toBe(2);
    await expect(canvasOf(page).locator("[data-shape-id]")).toHaveCount(2);

    // The hand pans from the chip too, and does not follow it.
    await page.keyboard.press("h");
    const now = await chip(page).boundingBox();
    if (!now) throw new Error("No chip box");
    await dragBy(page, { x: now.x + 20, y: now.y + now.height / 2 }, { x: now.x + 120, y: now.y + now.height / 2 });
    await expect.poll(async () => Math.round(((await chip(page).boundingBox())?.x ?? 0) - now.x)).toBe(100);
    expect(pages).toHaveLength(2);
    expect((await read(page, id)).shapes).toEqual(before.shapes);
  });

  test("Remove source is one step, and Undo brings the chip back", async ({ page }) => {
    const id = await open(page, [{ kind: "text", x: 40, y: 40, w: 300, h: 100, text: "Cited words", cite: source }], "freeform");
    await canvasOf(page).locator('[data-shape-id="seed-1"]').click({ position: { x: 10, y: 10 } });
    await expect(inspector(page).getByRole("heading", { name: "Source" })).toBeVisible();
    await expect(inspector(page).getByText(CHIP, { exact: true })).toBeVisible();
    await inspector(page).getByRole("button", { name: "Remove source" }).click();
    await expect(chip(page)).toHaveCount(0);
    await expect(inspector(page).getByRole("heading", { name: "Source" })).toHaveCount(0);
    await expect.poll(async () => "cite" in ((await read(page, id)).shapes[0] ?? {})).toBe(false);
    await undo(page).click();
    await expect(chip(page)).toBeVisible();
    await expect(undo(page)).toBeDisabled();
    await expect.poll(async () => (await read(page, id)).shapes[0]?.cite).toEqual(source);
  });

  test("the chip survives a reload", async ({ page }) => {
    const id = await open(page, [{ x: 0, y: 0 }], "freeform");
    await library(page);
    await card(page).click();
    await expect.poll(async () => (await cited(page, id)).length).toBe(1);
    await page.reload();
    await expect(chip(page)).toHaveAttribute("href", HREF);
    await expect(chip(page)).toHaveCount(1);
  });

  test("a chip whose document is gone still renders", async ({ page }) => {
    await open(page, [{ kind: "text", x: 40, y: 40, w: 300, h: 100, text: "Old words", cite: { docId: "doc-gone", title: "Removed memo (sample)", page: 1 } }], "freeform");
    await expect(canvasOf(page).getByRole("link", { name: "Removed memo (sample), p. 1" })).toHaveAttribute("href", "/library/doc-gone#doc-page-1");
  });

  test("a Space home card stays one link, and the board has no serious a11y violation", async ({ page }) => {
    await open(page, [{ ...slide, cite: source }, { kind: "text", parentId: "seed-1", x: 40, y: 40, w: 300, h: 100, text: "Cited words", cite: source }]);
    await openFirstSlide(page);
    await expect(chip(page)).toHaveCount(2);
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "open-slide-citations" });
    await page.goto("/space");
    const recent = page.getByRole("region", { name: "Recent boards" }).getByRole("link", { name: /Test board/ });
    await expect(recent).toContainText(CHIP);
    await expect(recent.locator("a")).toHaveCount(0);
  });
});
test.describe("Agent log steps", () => {
  const ECO = "Grade 7 Ecosystems (sample)";
  const HREF = "/library/doc-ecosystems#doc-page-1";
  const source = { docId: "doc-ecosystems", title: ECO, page: 1 };
  const cited: Partial<Shape> = { kind: "text", x: 40, y: 40, w: 300, h: 100, text: "Cited words", cite: source };
  const plain: Partial<Shape> = { kind: "text", x: 400, y: 40, w: 300, h: 100, text: "Plain words" };
  const canvasOf = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const log = (page: Page) => page.getByRole("list").filter({ hasText: "Check gaps" }).first();
  const drafted = (page: Page) => page.getByRole("button", { name: "Drafted 1 frame", exact: true });
  const linked = (page: Page) => page.getByRole("button", { name: "Linked 1 library source", exact: true });
  const read = async (page: Page, id: string) => ((await (await page.request.get(`/api/harness/boards/${id}`)).json()) as { board: Board }).board;

  async function open(page: Page, shapes: Partial<Shape>[], mode: "slides" | "freeform" = "freeform") {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode });
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    return boardId;
  }

  async function draft(page: Page, words: string) {
    await page.getByLabel("Agent prompt").fill(words);
    await page.getByRole("button", { name: "Draft section" }).click();
  }

  async function revise(page: Page, id: string) {
    await canvasOf(page).locator(`[data-shape-id="${id}"]`).click({ position: { x: 10, y: 10 } });
    await page.getByRole("button", { name: "Revise this section" }).click();
  }

  test("Drafted 1 frame opens, and its item selects the frame", async ({ page }) => {
    const id = await open(page, [plain]);
    await draft(page, "Water cycle");
    await expect(drafted(page)).toHaveAttribute("aria-expanded", "false");
    await expect(log(page).getByRole("button", { name: "Water cycle", exact: true })).toHaveCount(0);
    await drafted(page).click();
    await expect(drafted(page)).toHaveAttribute("aria-expanded", "true");

    await expect.poll(async () => (await read(page, id)).shapes.some((shape) => shape.generated)).toBe(true);
    const frame = (await read(page, id)).shapes.find((shape) => shape.generated);
    if (!frame) throw new Error("No drafted frame");
    await canvasOf(page).locator('[data-shape-id="seed-1"]').click({ position: { x: 10, y: 10 } });
    const box = canvasOf(page).locator(`[data-shape-id="${frame.id}"]`);
    await expect(box).not.toHaveAttribute("data-selected", "true");
    await log(page).getByRole("button", { name: "Water cycle", exact: true }).click();
    await expect(box).toHaveAttribute("data-selected", "true");
  });

  test("in Slides the item opens that slide, and a deleted one is plain words", async ({ page }) => {
    await open(page, [{ kind: "frame", x: 80, y: 80, w: 640, h: 360, text: "Alpha slide", slide: true }], "slides");
    await draft(page, "Water cycle");
    await drafted(page).click();
    const item = log(page).getByRole("button", { name: "Water cycle", exact: true });
    await item.click();
    await expect(page.getByRole("button", { name: "All slides" })).toBeVisible();
    await expect(canvasOf(page).getByText("Water cycle")).toBeVisible();
    await expect(canvasOf(page).getByText("Alpha slide")).toHaveCount(0);

    await page.getByRole("button", { name: "All slides" }).click();
    await page.getByRole("listbox", { name: "Slides" }).getByRole("option", { name: /Water cycle/ }).click();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("listbox", { name: "Slides" }).getByRole("option")).toHaveCount(1);
    await expect(item).toHaveCount(0);
    await expect(log(page).getByRole("listitem").getByRole("listitem")).toHaveText(["Water cycle"]);
  });

  test("a revision of a chip shape links its library source, and the link survives a save and reload", async ({ page }) => {
    const id = await open(page, [cited]);
    await revise(page, "seed-1");
    await expect(linked(page)).toBeVisible();
    await linked(page).click();
    const link = log(page).getByRole("link", { name: `${ECO}, p. 1`, exact: true });
    await expect(link).toHaveAttribute("href", HREF);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener");
    await expect.poll(async () => (await read(page, id)).log.some((entry) => entry.kind === "step" && entry.label === "Linked 1 library source")).toBe(true);
    await page.reload();
    await linked(page).click();
    await expect(link).toHaveAttribute("href", HREF);
    await expect(page.getByText(/^Read /)).toHaveCount(0);
  });

  test("a plain draft and a revision with no chip have no source step", async ({ page }) => {
    await open(page, [cited, plain]);
    await draft(page, "Water cycle");
    await expect(drafted(page)).toBeVisible();
    await revise(page, "seed-2");
    await expect(page.getByText("Check gaps", { exact: true })).toHaveCount(2);
    await expect(page.getByText(/^Linked /)).toHaveCount(0);
  });

  test("on a phone a long slide title is cut short and the panel stays on screen", async ({ page }) => {
    await open(page, [plain]);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "agent", exact: true }).click();
    await draft(page, "Water cycle with a first line far too long to fit across the panel of a small phone screen");
    await drafted(page).click();
    const item = log(page).getByRole("button", { name: /^Water cycle/ });
    await expect(item).toBeVisible();
    expect(await item.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    const send = await page.getByRole("button", { name: "Draft section" }).boundingBox();
    expect(send && send.x + send.width <= 375).toBe(true);
  });

  test("the seeded Drafted 10 frames stays plain", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space/board-ecosystems");
    await expect(page.getByText("Drafted 10 frames", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Drafted 10 frames" })).toHaveCount(0);
  });

  test("Enter and Space toggle a step, with no serious a11y violation while open", async ({ page }) => {
    await open(page, [cited]);
    await revise(page, "seed-1");
    await draft(page, "Water cycle");
    for (const step of [linked(page), drafted(page)]) {
      await step.focus();
      await page.keyboard.press("Enter");
      await expect(step).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Space");
      await expect(step).toHaveAttribute("aria-expanded", "false");
      await page.keyboard.press("Space");
      await expect(step).toHaveAttribute("aria-expanded", "true");
    }
    expectKnown(await audit(page), { page: "space-board", theme: "light", state: "agent-log-open" });
  });
});

test.describe("Exports", () => {
  test("the print deck holds every text on a slide, each on its own line", async ({ page }) => {
    await login(page, "faculty");
    const boardId = await seedBoard(
      page,
      [
        { kind: "frame", x: 80, y: 80, w: 640, h: 360, slide: true },
        { kind: "text", parentId: "seed-1", x: 24, y: 28, w: 300, h: 100, text: "Practice\nA short task for pairs." },
        { kind: "text", parentId: "seed-1", x: 24, y: 200, w: 300, h: 80, text: "Added box" },
      ],
      { mode: "slides" },
    );
    await page.goto(`/space/${boardId}`);
    await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    const heading = page.locator(".print-root article h1");
    await expect(heading).toBeVisible();
    await expect.poll(() => heading.innerText()).toBe("Practice\nA short task for pairs.\nAdded box");
  });
});

test.describe("Space accessibility (Phase 5)", () => {
  const names = ["Alpha", "Beta", "Gamma"];
  const deck: Partial<Shape>[] = names.map((name, index) => ({ kind: "frame", x: 80 + index * 700, y: 80, w: 640, h: 360, text: `${name} slide`, slide: true }));
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tile = (page: Page, name: string) => grid(page).getByRole("option", { name: new RegExp(name) });
  const canvas = (page: Page) => page.getByRole("region", { name: "Canvas" });
  const back = (page: Page) => page.getByRole("button", { name: "All slides" });
  const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
  /** The ring is drawn over the canvas's own content, on its ::after. */
  const ring = (page: Page) => canvas(page).evaluate((node) => getComputedStyle(node, "::after").boxShadow);

  async function open(page: Page, shapes: Partial<Shape>[] = deck, opts: { title?: string } = {}) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode: "slides", ...opts });
    await page.goto(`/space/${boardId}`);
    await expect(grid(page)).toBeVisible();
    return boardId;
  }

  test("deleting the open slide moves focus to the slide that took its place", async ({ page }) => {
    await open(page);
    await tile(page, "Beta").click();
    await page.keyboard.press("Enter");
    await expect(back(page)).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(grid(page).getByRole("option")).toHaveCount(2);
    await expect(tile(page, "Gamma")).toBeFocused();
    // The last slide: the one before it.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Delete");
    await expect(tile(page, "Alpha")).toBeFocused();
    // The only slide: Add slide. Deleted from the canvas menu this time.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: /^Delete/ }).click();
    await expect(page.getByRole("button", { name: "Add slide" })).toBeFocused();
  });

  test("the canvas shows a ring for the keyboard and none for a click", async ({ page }) => {
    await open(page);
    await tile(page, "Alpha").dblclick();
    await expect(back(page)).toBeVisible();
    await canvas(page).click({ position: { x: 8, y: 200 } });
    await expect(canvas(page)).toBeFocused();
    expect(await ring(page)).toBe("none");
    await back(page).click();
    await tile(page, "Beta").focus();
    await page.keyboard.press("Enter");
    await expect(canvas(page)).toBeFocused();
    await expect.poll(() => ring(page)).toContain("inset");
  });

  test("a selection that moves from one slide to another is said again", async ({ page }) => {
    await open(page);
    const region = page.locator("[data-space-announcer]");
    await tile(page, "Beta").click();
    await expect(region).toHaveText("1 object selected");
    // Every line the live region puts in the page: a screen reader speaks what is added.
    await region.evaluate((node) => {
      const heard: string[] = [];
      Object.assign(window, { heard });
      new MutationObserver((records) => {
        for (const record of records) for (const added of record.addedNodes) if (added.textContent) heard.push(added.textContent);
      }).observe(node, { childList: true, subtree: true });
    });
    await tile(page, "Gamma").click();
    await tile(page, "Alpha").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual(["1 object selected", "1 object selected"]);
  });

  test("the grid's inspector does not offer a nudge, an open slide does", async ({ page }) => {
    await open(page);
    await tile(page, "Alpha").focus();
    await page.keyboard.press("Escape");
    await expect(inspector(page)).toContainText("Delete removes, Escape deselects.");
    await expect(inspector(page)).not.toContainText("nudge");
    await page.keyboard.press("Enter");
    await expect(back(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(inspector(page)).toContainText("Arrow keys nudge");
  });

  test("below 768 a note says to use a larger screen, and the inspector lists no keys", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // One slide, so the grid has empty space under it.
    await open(page, deck.slice(0, 1));
    await expect(page.getByText("Use a larger screen to edit.")).toBeVisible();
    // A tap on the grid's empty space clears the selection, so the inspector shows its empty state.
    const box = (await canvas(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 160);
    await page.getByRole("button", { name: "inspector", exact: true }).click();
    await expect(inspector(page).getByText("Select an object on the canvas to edit it.")).toBeVisible();
    await expect(inspector(page).getByText(/Delete removes/)).toBeHidden();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByText("Use a larger screen to edit.")).toBeHidden();
  });

  test("at 768 the board title is whole, before and after an edit", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await open(page, deck, { title: "Grade 7 ecosystems" });
    const title = page.getByRole("textbox", { name: "Board title" });
    /** Pixels of the title that the field cannot show. An input's own scrollWidth does not report it. */
    const cut = () =>
      title.evaluate((node: HTMLInputElement) => {
        const style = getComputedStyle(node);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return Math.max(0, Math.ceil(pen.measureText(node.value).width - (node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))));
      });
    expect(await cut()).toBe(0);
    const header = page.locator("header").filter({ has: title });
    const height = (await header.boundingBox())?.height;
    await tile(page, "Beta").click();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByText("Edits since last save")).toBeVisible();
    expect(await cut()).toBe(0);
    // The first edit does not move the canvas down.
    expect((await header.boundingBox())?.height).toBe(height);
    for (const name of ["Present", "Export sample deck as PPTX"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport();
  });
});

test.describe("Space behaviour (Phase 5)", () => {
  const names = ["Alpha", "Beta", "Gamma"];
  // Beta is locked: lock holds its content, not its place in the deck.
  const deck: Partial<Shape>[] = names.map((name, index) => ({ kind: "frame", x: 80 + index * 700, y: 80, w: 640, h: 360, text: `${name} slide`, slide: true, ...(name === "Beta" ? { locked: true } : {}) }));
  const grid = (page: Page) => page.getByRole("listbox", { name: "Slides" });
  const tile = (page: Page, name: string) => grid(page).getByRole("option", { name: new RegExp(name) });
  const reads = (page: Page, order: string[]) => expect(grid(page).getByRole("option")).toHaveText(order.map((name) => new RegExp(name)));
  const said = (page: Page) => page.locator("[data-space-announcer]");
  const earlier = (page: Page) => page.getByRole("button", { name: "Move earlier" });
  const later = (page: Page) => page.getByRole("button", { name: "Move later" });

  async function open(page: Page, shapes: Partial<Shape>[] = deck) {
    await login(page, "faculty");
    const boardId = await seedBoard(page, shapes, { mode: "slides" });
    await page.goto(`/space/${boardId}`);
    await expect(grid(page)).toBeVisible();
    return boardId;
  }

  /** The move button is inside the tile's box, big enough for a finger, and on top where it is. */
  async function sits(page: Page, button: Locator, name: string) {
    await expect
      .poll(async () => {
        const [at, box] = [await button.boundingBox(), await tile(page, name).boundingBox()];
        return Boolean(at && box && at.width >= 44 && at.height >= 44 && at.x >= box.x && at.y >= box.y && at.x + at.width <= box.x + box.width && at.y + at.height <= box.y + box.height);
      })
      .toBe(true);
    expect(await button.evaluate((node) => node.contains(document.elementFromPoint(node.getBoundingClientRect().x + 22, node.getBoundingClientRect().y + 22)))).toBe(true);
  }

  test.describe("a touch pointer", () => {
    test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

    test("moves the selected slide with buttons on its tile, locked or not", async ({ page }) => {
      await open(page);
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      await tile(page, "Beta").tap();
      await sits(page, later(page), "Beta");
      await sits(page, earlier(page), "Beta");
      expectKnown(await audit(page), { page: "space-board", theme: "light", state: "touch-reorder" });

      await later(page).tap();
      await reads(page, ["Alpha", "Gamma", "Beta"]);
      await expect(said(page)).toHaveText("Slide moved to position 3 of 3");
      await expect(later(page)).toBeFocused();
      await sits(page, later(page), "Beta");
      await later(page).tap();
      await expect(said(page)).toHaveText("This is the last slide.");
      await earlier(page).tap();
      await earlier(page).tap();
      await reads(page, ["Beta", "Alpha", "Gamma"]);
      await expect(said(page)).toHaveText("Slide moved to position 1 of 3");
      await earlier(page).tap();
      await expect(said(page)).toHaveText("This is the first slide.");
      // The buttons go with the selection.
      await tile(page, "Gamma").tap();
      await sits(page, earlier(page), "Gamma");
      await expect(earlier(page)).toHaveCount(1);
    });

    // Below 1024 the canvas is hidden while another pane shows, and a selection made there must still carry the buttons.
    test("puts the buttons on a slide drafted from the Agent pane", async ({ page }) => {
      await page.setViewportSize({ width: 820, height: 1180 });
      await open(page);
      await tile(page, "Beta").tap();
      await sits(page, later(page), "Beta");
      await page.getByRole("button", { name: "agent", exact: true }).tap();
      await page.getByLabel("Agent prompt").fill("Water cycle");
      await page.getByRole("button", { name: "Draft section" }).tap();
      await page.getByRole("button", { name: "canvas", exact: true }).tap();
      await expect(tile(page, "Water cycle")).toHaveAttribute("aria-selected", "true");
      await sits(page, later(page), "Water cycle");
      await sits(page, earlier(page), "Water cycle");
    });

    test("shows no buttons on a phone, which only looks", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await open(page);
      await expect(tile(page, "Alpha")).toHaveAttribute("aria-selected", "true");
      await expect(earlier(page)).toHaveCount(0);
    });
  });

  test("a mouse gets no move buttons, and Alt+Down still moves a locked slide", async ({ page }) => {
    await open(page);
    await tile(page, "Beta").click();
    await expect(tile(page, "Beta")).toHaveAttribute("aria-selected", "true");
    await expect(earlier(page)).toHaveCount(0);
    await page.keyboard.press("Alt+ArrowDown");
    await reads(page, ["Alpha", "Gamma", "Beta"]);
  });

  test("PageDown and PageUp move through Present, as a clicker sends them", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Present", exact: true }).click();
    const counter = page.getByRole("dialog", { name: "Present" }).locator("[data-present-counter]");
    await expect(counter).toHaveText("1 / 3");
    await page.keyboard.press("PageDown");
    await expect(counter).toHaveText("2 / 3");
    await page.keyboard.press("PageDown");
    await expect(counter).toHaveText("3 / 3");
    await page.keyboard.press("PageUp");
    await expect(counter).toHaveText("2 / 3");
  });

  test("Revise this section on a slide with locked words says so and adds nothing", async ({ page }) => {
    const boardId = await open(page, [
      { kind: "frame", x: 80, y: 80, w: 640, h: 360, slide: true },
      { kind: "text", parentId: "seed-1", x: 24, y: 28, w: 300, h: 60, text: "Alpha slide", locked: true },
    ]);
    await tile(page, "Alpha").click();
    await page.getByRole("button", { name: "Revise this section" }).click();
    await expect(page.getByText("Locked. Unlock to edit.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
    const { board } = (await (await page.request.get(`/api/harness/boards/${boardId}`)).json()) as { board: Board };
    expect(board.shapes).toHaveLength(2);
  });
});
