// Usage: PORT=3200 pnpm exec tsx scripts/loop-shots.mts --out docs/screens/loop/<set>
// Shoots every page and state of e2e/routes.ts, light and dark, at 1440 and 375, against a running app on the mock API.
// Resets the app's data before each shot, so a shot does not depend on the ones before it. Exits 1 if any is missing.
import { chromium } from "@playwright/test";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { login, reset, visit } from "../e2e/helpers";
import { pages, states, type PageDef, type StateDef } from "../e2e/routes";

const { values } = parseArgs({ options: { out: { type: "string" } } });
if (!values.out) {
  console.error("usage: loop-shots --out <dir>");
  process.exit(1);
}
const out = path.resolve(values.out);
await mkdir(out, { recursive: true });

type Shot = { name: string; row: PageDef; state?: StateDef };
const shots: Shot[] = [
  ...pages.map((row) => ({ name: row.name, row })),
  ...states.map((state) => {
    const row = pages.find((item) => item.name === state.on);
    if (!row) throw new Error(`no page row for ${state.on}`);
    return { name: `${state.on}.${state.name}`, row, state };
  }),
];

const baseURL = `http://127.0.0.1:${process.env.PORT ?? "3100"}`;
const browser = await chromium.launch();
const missing: string[] = [];
let saved = 0;

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 375]) {
    for (const { name, row, state } of shots) {
      // A state with a width of its own exists only there.
      if (state?.width && state.width !== width) continue;
      const file = `${name}-${theme}-${width}.png`;
      // An older shot left behind would pass for this one.
      await rm(path.join(out, file), { force: true });
      const context = await browser.newContext({ baseURL, viewport: { width, height: width < 768 ? 812 : 900 }, colorScheme: theme, reducedMotion: "reduce" });
      try {
        context.setDefaultTimeout(20_000);
        await context.addInitScript((value) => window.localStorage.setItem("theme", value), theme);
        const page = await context.newPage();
        await reset(page);
        if (row.as !== "public") await login(page, row.as);
        await visit(page, row);
        if (state) {
          await state.open(page);
          await state.shows(page).waitFor();
        }
        // A picture still loading would be a blank box. A lazy one below the fold never loads on its own.
        await page.evaluate(() => Promise.all([...document.images].map((image) => ((image.loading = "eager"), image.decode().catch(() => undefined)))));
        // The dev server's own badge is not part of the app.
        await page.screenshot({ path: path.join(out, file), animations: "disabled", style: "nextjs-portal { display: none !important; }" });
        saved += 1;
      } catch (error) {
        // The first line only: Playwright's call log repeats what was typed into the sign-in form.
        missing.push(`${file}: ${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}`);
      } finally {
        await context.close();
      }
    }
  }
}

await browser.close();
console.log(`saved ${saved} shots to ${out}`);
if (missing.length > 0) {
  console.error(`missing ${missing.length}:\n${missing.join("\n")}`);
  process.exitCode = 1;
}
