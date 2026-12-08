import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { known } from "./a11y-known";

export async function reset(page: Page) {
  const response = await page.request.post("/api/harness/reset");
  expect(response.ok()).toBeTruthy();
}

export async function login(page: Page, username: string) {
  // Leave the app first: a pending request on the old page gets a 401 once the cookie is gone, and the app
  // redirects to /login while this goto is running.
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("123456");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

export type Finding = { rule: string; nodes: number; targets: string[] };
export type Theme = "light" | "dark";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** The title in src/app/layout.tsx. A page that still shows it has not named itself. */
const DEFAULT_TITLE = "It's Tabi";
/** A colour or opacity caught mid-transition gives a contrast result that changes from run to run. */
const STILL = "*, *::before, *::after { transition: none !important; animation: none !important; }";

/**
 * What reaches past the right edge of the window inside `root` (else #content, else main, else body), outermost nodes only.
 * A box clipped by its parent counts. The scaled slides inside a thumbnail and screen-reader-only text do not.
 */
export async function noOverflow(page: Page, root?: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const roots = selector ? [...document.querySelectorAll(selector)] : [document.querySelector("#content") ?? document.querySelector("main") ?? document.body];
    const nodes = roots.flatMap((node) => [node, ...node.querySelectorAll("*")]);
    // More than the container itself, so a renamed id cannot leave the check empty.
    if (nodes.length <= 1) return ["nothing to check"];
    const width = window.innerWidth;
    const past = new Set(nodes.filter((node) => !node.closest("[data-slide-thumb], .sr-only") && node.getBoundingClientRect().right > width + 0.5));
    const found = [...past]
      .filter((node) => !node.parentElement || !past.has(node.parentElement))
      .map((node) => {
        const name = node.getAttribute("aria-label");
        const classes = (node.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
        return `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : classes ? `.${classes}` : ""}${name ? `[${name}]` : ""}`;
      });
    const scrolls = document.documentElement.scrollWidth;
    return found.length === 0 && scrolls > width ? [`html scrolls to ${scrolls}`] : found;
  }, root);
}

/**
 * The one accessibility check: axe (WCAG 2.2 AA, serious and critical) plus overflow, main-count and title,
 * at the window's current size and theme. `root` narrows axe and overflow to part of the page.
 */
export async function audit(page: Page, opts: { root?: string; skipAxe?: boolean } = {}): Promise<Finding[]> {
  const still = await page.addStyleTag({ content: STILL });
  try {
    const found: Finding[] = [];
    if (!opts.skipAxe) {
      // options() replaces the whole option object, so withTags() has to come after it.
      const axe = new AxeBuilder({ page }).options({ rules: { "target-size": { enabled: true } } }).withTags(TAGS);
      const { violations } = await (opts.root ? axe.include(opts.root) : axe).analyze();
      for (const item of violations) {
        if (item.impact !== "serious" && item.impact !== "critical") continue;
        found.push({ rule: item.id, nodes: item.nodes.length, targets: item.nodes.map((node) => node.target.join(" ")) });
      }
    }
    const wide = await noOverflow(page, opts.root);
    const { width, mains, title } = await page.evaluate(() => ({ width: window.innerWidth, mains: document.querySelectorAll("main, [role=main]").length, title: document.title.trim() }));
    if (wide.length > 0) found.push({ rule: `overflow-${width}`, nodes: wide.length, targets: wide });
    if (mains !== 1) found.push({ rule: "main-count", nodes: 1, targets: [`${mains} main landmarks`] });
    if (title === "" || title === DEFAULT_TITLE) found.push({ rule: "title", nodes: 1, targets: [title === "" ? "empty title" : "the layout default"] });
    return found;
  } finally {
    await still.evaluate((node) => (node as ChildNode).remove());
  }
}

export const knownKey = (rule: string, page: string, theme: Theme, state?: string) => `${rule}@${page}/${theme}${state ? `/${state}` : ""}`;

/** The ratchet: the findings at one (page, theme, state) must equal what a11y-known.ts lists for it, no more and no fewer. */
export function expectKnown(found: Finding[], at: { page: string; theme: Theme; state?: string }) {
  const where = knownKey("", at.page, at.theme, at.state);
  const expected = Object.fromEntries(Object.entries(known).filter(([key]) => key.slice(key.indexOf("@")) === where));
  const actual = Object.fromEntries(found.map((finding) => [knownKey(finding.rule, at.page, at.theme, at.state), finding.nodes]));
  const detail = found.map((finding) => `${finding.rule}: ${finding.targets.join(" | ")}`).join("\n");
  expect.soft(actual, `a11y findings at ${where} differ from e2e/a11y-known.ts\n${detail}`).toEqual(expected);
}
