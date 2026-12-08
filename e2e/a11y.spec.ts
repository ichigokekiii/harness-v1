import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { roles } from "../src/lib/domain";
import { canVisit, navigation, ruleFor } from "../src/lib/rbac";
import { known } from "./a11y-known";
import { audit, expectKnown, focusWalk, login, nontextContrast, reset, visit, type Theme } from "./helpers";
import { accountOf, exempt, keysState, pages, schools, schoolState, states, walkState, type PageDef } from "./routes";

test.beforeEach(async ({ page }) => {
  await reset(page);
  // The entrance animations run in script, so audit()'s CSS freeze cannot stop them and a contrast read
  // mid-fade is a false finding. They all honour reduced motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
});

const themes = ["light", "dark"] as const;
/** The school palettes change these and nothing but colour, so their pass keeps only the colour rules. */
const COLOUR_RULES = ["color-contrast", "link-in-text-block", "nontext-contrast"];

/** What next-themes does for attribute="class", without leaving the page. */
async function theme(page: Page, to: Theme) {
  await page.evaluate((name) => {
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(name);
  }, to);
}

test("every page.tsx is in the table or exempt", () => {
  const app = path.join(__dirname, "..", "src", "app");
  const files = readdirSync(app, { recursive: true, encoding: "utf8" }).filter((file) => path.basename(file) === "page.tsx");
  const patterns = files.map((file) => `/${path.dirname(file).split(path.sep).join("/")}`.replace(/\/\.$/, "/"));
  const listed = [...new Set<string>(pages.map((row) => row.pattern)), ...Object.keys(exempt)];
  expect([...patterns].sort()).toEqual(listed.sort());
});

test("the table covers each role's navigation and nothing a role may not open", () => {
  for (const role of roles) {
    for (const { href } of [...navigation[role], { href: "/settings" }]) {
      expect(pages.some((row) => row.path === href && row.as === accountOf[role]), `${role} ${href} has a row`).toBe(true);
    }
  }
  for (const row of pages) {
    if (row.as === "public") {
      expect(ruleFor(row.path), `${row.path} is public`).toBeUndefined();
      continue;
    }
    const role = roles.find((item) => accountOf[item] === row.as);
    expect(role !== undefined && canVisit(role, row.path), `${row.as} may open ${row.path}`).toBe(true);
  }
});

/** Every `page/theme` and `page/theme/state` some test compares with the ratchet. A key outside this set is never read. */
function audited(): Set<string> {
  // The title test below.
  const found = new Set<string>(["all/light"]);
  for (const row of pages) {
    for (const name of themes) {
      found.add(`${row.name}/${name}`);
      found.add(`${row.name}/${name}/${walkState}`);
      if (row.as !== "public") for (const school of schools) found.add(`${row.name}/${name}/${schoolState(school)}`);
    }
  }
  for (const state of states) {
    for (const name of state.themes ?? themes) found.add(`${state.on}/${name}/${state.name}`);
    if (state.dialog) found.add(`${state.on}/light/${keysState(state.name)}`);
  }
  // The state audits other specs make, read from their source so a renamed one cannot leave its keys behind.
  const specs = readdirSync(__dirname).filter((file) => file.endsWith(".spec.ts") && !file.startsWith("a11y"));
  for (const file of specs) {
    for (const [, page, name, state] of readFileSync(path.join(__dirname, file), "utf8").matchAll(/\{ page: "([^"]+)", theme: "([^"]+)", state: "([^"]+)" \}/g)) found.add(`${page}/${name}/${state}`);
  }
  return found;
}

test("every known finding names a page, theme and state that is audited", () => {
  const where = audited();
  expect(Object.keys(known).filter((key) => !where.has(key.slice(key.indexOf("@") + 1)))).toEqual([]);
});

test("a row whose data does not arrive fails instead of matching", async ({ page }) => {
  const row = pages.find((item) => item.name === "library")!;
  await login(page, "faculty");
  await page.route("**/api/harness/library?*", (route) => route.abort());
  await expect(visit(page, row)).rejects.toThrow("library has loaded");
});

test("no two route patterns share a title", async ({ page }) => {
  test.setTimeout(180_000);
  const titles = new Map<string, string>();
  let account: PageDef["as"] = "public";
  for (const row of pages) {
    if (row.as !== "public" && row.as !== account) {
      await login(page, row.as);
      account = row.as;
    }
    await visit(page, row);
    titles.set(row.pattern, await page.title());
  }
  const all = [...titles.values()];
  const shared = [...titles].filter(([, title]) => all.indexOf(title) !== all.lastIndexOf(title));
  expectKnown(shared.length === 0 ? [] : [{ rule: "title-unique", nodes: shared.length, targets: shared.map(([pattern, title]) => `${pattern} "${title}"`) }], { page: "all", theme: "light" });
});

for (const row of pages) {
  test(`${row.name} (${row.path}) matches the known findings`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    if (row.as !== "public") await login(page, row.as);
    await visit(page, row);
    const light = await audit(page);
    await theme(page, "dark");
    const dark = await audit(page);
    // After both audits: it moves focus through the fields.
    dark.push(...(await nontextContrast(page.locator("body"))));
    await theme(page, "light");
    light.push(...(await nontextContrast(page.locator("body"))));
    // A phone loads the page at its own width, so load it again rather than shrinking the desktop one.
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      await visit(page, row);
      light.push(...(await audit(page, { skipAxe: true })).filter((finding) => finding.rule.startsWith("overflow-")));
    }
    expectKnown(light, { page: row.name, theme: "light" });
    expectKnown(dark, { page: row.name, theme: "dark" });
  });
}

for (const state of states) {
  test(`${state.on} with ${state.name} matches the known findings`, async ({ page }) => {
    test.setTimeout(90_000);
    const row = pages.find((item) => item.name === state.on)!;
    const width = state.width ?? 1440;
    await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
    await login(page, row.as);
    await visit(page, row);
    await state.open(page);
    const shows = state.shows(page);
    const found = new Map<Theme, Awaited<ReturnType<typeof audit>>>();
    for (const name of state.themes ?? themes) {
      await theme(page, name);
      await expect(shows).toBeVisible();
      found.set(name, await audit(page));
      // Still open, so the audit read the state and not the page behind it.
      await expect(shows).toBeVisible();
    }
    // After every audit: it moves focus and the mouse, which closes a preview. A state with no field of its own is left alone.
    const fields = await shows.locator("input, textarea, select").count();
    for (const [name, list] of found) {
      await theme(page, name);
      if (fields > 0) list.push(...(await nontextContrast(shows)));
      expectKnown(list, { page: state.on, theme: name, state: state.name });
    }
  });
}

for (const role of roles) {
  for (const school of schools) {
    test(`${role} pages keep their contrast in the ${school} colours`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await login(page, accountOf[role]);
      const primary = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary"));
      for (const row of pages.filter((item) => item.as === accountOf[role])) {
        await visit(page, row);
        const plain = await primary();
        // The Settings switch only offers a person their own school, so set what it sets.
        await page.evaluate((id) => (document.documentElement.dataset.school = id), school);
        expect(await primary(), `${school} colours apply`).not.toBe(plain);
        const light = await audit(page);
        await theme(page, "dark");
        const dark = await audit(page);
        await theme(page, "light");
        const walk = await focusWalk(page, 200);
        expect(await primary(), `${school} colours stayed on`).not.toBe(plain);
        const colour = (list: typeof light) => list.filter((finding) => COLOUR_RULES.includes(finding.rule));
        expectKnown(colour([...light, ...walk.light]), { page: row.name, theme: "light", state: schoolState(school) });
        expectKnown(colour([...dark, ...walk.dark]), { page: row.name, theme: "dark", state: schoolState(school) });
      }
    });
  }
}
