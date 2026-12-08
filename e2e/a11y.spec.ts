import { readdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { roles } from "../src/lib/domain";
import { canVisit, navigation, ruleFor } from "../src/lib/rbac";
import { known } from "./a11y-known";
import { audit, expectKnown, login, reset } from "./helpers";
import { accountOf, exempt, pages, type PageDef } from "./routes";

test.beforeEach(async ({ page }) => {
  await reset(page);
  // The entrance animations run in script, so audit()'s CSS freeze cannot stop them and a contrast read
  // mid-fade is a false finding. They all honour reduced motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** Loads a row and waits until it has drawn: the right URL, the row's loaded content, no skeleton left. */
async function visit(page: Page, row: PageDef) {
  await page.goto(row.path);
  await expect(page).toHaveURL((url) => url.pathname === row.path);
  for (const text of row.ready) await expect(page.locator("#content, main").getByText(text).first(), `${row.name} has loaded "${text}"`).toBeAttached();
  await expect(page.locator(".animate-pulse")).toHaveCount(0);
  // The server sends the sign-in card faded out; hydration shows it. Read before that, its contrast is meaningless.
  if (row.name === "login") await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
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

test("every known finding names a page that is audited", () => {
  // "kit" is audited by kit.spec.ts, "all" by the title test below.
  const names = new Set<string>([...pages.map((row) => row.name), "kit", "all"]);
  expect(Object.keys(known).filter((key) => !names.has(key.slice(key.indexOf("@") + 1).split("/")[0] ?? ""))).toEqual([]);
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
    // What next-themes does for attribute="class", without leaving the page.
    await page.evaluate(() => document.documentElement.classList.replace("light", "dark"));
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const dark = await audit(page);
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
