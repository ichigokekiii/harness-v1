// Manuscript Figure 19, the Space board: the sample lesson board in Freeform, with Move, Draw, Chat and Generate in the toolbar.
// Usage: PORT=3200 node scripts/capture-fig-19.mjs
// Needs a running server. It resets that server's sample data first, so the picture is the same every time.
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.PORT ?? "3100"}`;
const out = new URL("../docs/screens/fig-19/", import.meta.url).pathname;
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
// 2x, so the figure stays sharp in print.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "light" });
await context.addInitScript(() => window.localStorage.setItem("theme", "light"));
const page = await context.newPage();
await fetch(`${base}/api/harness/reset`, { method: "POST" });

await page.goto(`${base}/login`);
await page.getByLabel("Username").fill("faculty");
await page.getByLabel("Password").fill("123456");
await page.getByRole("button", { name: "Log in" }).click();
await page.waitForURL((url) => !url.pathname.startsWith("/login"));

// The sample board opens as slides, with its ten frames in one long row. The figure shows them on the canvas, three to a row,
// so all of them are on screen at once.
const read = await page.request.get(`${base}/api/harness/boards/board-ecosystems`);
if (!read.ok()) throw new Error(`Could not read the sample board: ${read.status()}`);
const { board } = await read.json();
let place = 0;
const shapes = board.shapes.map((shape) => {
  if (shape.kind !== "frame" || shape.parentId) return shape;
  const at = { x: 80 + (place % 3) * 680, y: 80 + Math.floor(place / 3) * 400 };
  place += 1;
  return { ...shape, ...at };
});
const switched = await page.request.put(`${base}/api/harness/boards/board-ecosystems`, { data: { mode: "freeform", shapes, checkpoint: true } });
if (!switched.ok()) throw new Error(`Could not lay out the sample board: ${switched.status()}`);

await page.goto(`${base}/space/board-ecosystems`);
await page.waitForLoadState("networkidle");
const tools = page.getByRole("toolbar", { name: "Canvas tools" });
for (const name of ["Move", "Draw", "Chat", "Generate"]) await tools.getByRole("button", { name, exact: true }).waitFor();
// The sidebar slides shut first, then Fit all (Shift+1) centers the whole board in the canvas that is left.
await page.waitForTimeout(800);
await page.keyboard.press("Shift+1");
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}space-board.png` });

await browser.close();
console.log(`saved ${out}space-board.png`);
