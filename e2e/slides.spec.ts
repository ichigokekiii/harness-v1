import { expect, test } from "@playwright/test";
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
test.describe("Templates", () => {});
test.describe("Thumbnails", () => {});
test.describe("Slides grid", () => {});
test.describe("Grid keyboard", () => {});
test.describe("Reorder", () => {});
test.describe("Present", () => {});
test.describe("Frame presets", () => {});
test.describe("Space home", () => {});
test.describe("Library citation", () => {});
test.describe("Agent log steps", () => {});
