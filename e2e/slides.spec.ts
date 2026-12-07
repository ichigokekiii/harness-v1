import { expect, test, type Page } from "@playwright/test";
import type { AgentEntry, Board, Shape } from "../src/lib/domain";
import { login, reset } from "./helpers";
import { seedBoard } from "./space-helpers";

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

    for (const extra of [{ generated: false }, { generated: null }, { cite: null }, { cite: { ...cite, page: 0 } }, { cite: { ...cite, page: 1.5 } }, { cite: { docId: "d", page: 1 } }, { cite: { ...cite, title: "x".repeat(100_001) } }]) {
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
test.describe("Slides grid", () => {});
test.describe("Grid keyboard", () => {});
test.describe("Reorder", () => {});
test.describe("Present", () => {});
test.describe("Frame presets", () => {});
test.describe("Space home", () => {});
test.describe("Library citation", () => {});
test.describe("Agent log steps", () => {});
