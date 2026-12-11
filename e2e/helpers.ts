import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { known } from "./a11y-known";
import type { PageDef } from "./routes";

export async function reset(page: Page) {
  const response = await page.request.post("/api/harness/reset");
  expect(response.ok()).toBeTruthy();
}

/** The sample accounts' password, as in README.md. */
export const demoPassword = "123456";

export async function login(page: Page, username: string) {
  // Leave the app first: a pending request on the old page gets a 401 once the cookie is gone, and the app
  // redirects to /login while this goto is running.
  await page.goto("about:blank");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(demoPassword);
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
 * A box clipped by its parent counts. These do not: the scaled slides inside a thumbnail, screen-reader-only text, a canvas
 * that is panned (`data-camera`), and what a slide draws past its own edge while the slide itself fits (`data-slide-face`).
 */
export async function noOverflow(page: Page, root?: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const roots = selector ? [...document.querySelectorAll(selector)] : [document.querySelector("#content") ?? document.querySelector("main") ?? document.body];
    const nodes = roots.flatMap((node) => [node, ...node.querySelectorAll("*")]);
    // More than the container itself, so a renamed id cannot leave the check empty.
    if (nodes.length <= 1) return ["nothing to check"];
    const width = window.innerWidth;
    const wide = (node: Element) => node.getBoundingClientRect().right > width + 0.5;
    const meant = (node: Element) => {
      const face = node.parentElement?.closest("[data-slide-face]");
      return node.closest("[data-slide-thumb], .sr-only, [data-camera]") !== null || (face != null && !wide(face));
    };
    const past = new Set(nodes.filter((node) => wide(node) && !meant(node)));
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
 * WCAG 2.5.8's equivalent exception. An undersized target with `data-equivalent="<menu>: item; item"` is not a finding when
 * a right-click on `[data-menu-surface="<menu>"]` opens that menu with every item named, each on a target of 24 by 24 px or more.
 * Returns the targets that are still findings.
 */
async function withoutEquivalent(page: Page, targets: string[]): Promise<string[]> {
  const left: string[] = [];
  for (const target of targets) {
    const named = await page.locator(target).getAttribute("data-equivalent");
    const [menu, items] = named?.split(/: (.*)/) ?? [];
    if (!menu || !items || !(await offers(page, menu, items.split("; ")))) left.push(target);
  }
  return left;
}

async function offers(page: Page, name: string, items: string[]): Promise<boolean> {
  const surface = page.locator(`[data-menu-surface="${name}"]`);
  if ((await surface.count()) !== 1) return false;
  const box = await surface.boundingBox();
  if (!box) return false;
  // The surface's own corner, so the event's target is the surface and not something drawn on it.
  await surface.dispatchEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: box.x + 2, clientY: box.y + 2 });
  const menu = page.getByRole("menu", { name, exact: true });
  const opened = await menu.waitFor({ timeout: 2000 }).then(() => true, () => false);
  if (!opened) return false;
  const big = await menu.getByRole("menuitem").evaluateAll((rows) =>
    rows.flatMap((row) => {
      const size = row.getBoundingClientRect();
      return size.width >= 24 && size.height >= 24 ? [row.getAttribute("data-label") ?? row.textContent?.trim() ?? ""] : [];
    }),
  );
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  return items.every((item) => big.includes(item));
}

/**
 * The one accessibility check: axe (WCAG 2.2 AA, serious and critical) plus overflow, main-count and title,
 * at the window's current size and theme. `root` narrows axe and overflow to part of the page.
 */
export async function audit(page: Page, opts: { root?: string; skipAxe?: boolean } = {}): Promise<Finding[]> {
  const still = await page.addStyleTag({ content: STILL });
  try {
    const found: Finding[] = [];
    let small: string[] = [];
    if (!opts.skipAxe) {
      // options() replaces the whole option object, so withTags() has to come after it.
      const axe = new AxeBuilder({ page }).options({ rules: { "target-size": { enabled: true } } }).withTags(TAGS);
      const { violations } = await (opts.root ? axe.include(opts.root) : axe).analyze();
      for (const item of violations) {
        if (item.impact !== "serious" && item.impact !== "critical") continue;
        if (item.id === "target-size") {
          small = item.nodes.map((node) => node.target.join(" "));
          continue;
        }
        found.push({ rule: item.id, nodes: item.nodes.length, targets: item.nodes.map((node) => node.target.join(" ")) });
      }
    }
    const wide = await noOverflow(page, opts.root);
    const { width, mains, title } = await page.evaluate(() => ({ width: window.innerWidth, mains: document.querySelectorAll("main, [role=main]").length, title: document.title.trim() }));
    if (wide.length > 0) found.push({ rule: `overflow-${width}`, nodes: wide.length, targets: wide });
    if (mains !== 1) found.push({ rule: "main-count", nodes: 1, targets: [`${mains} main landmarks`] });
    if (title === "" || title === DEFAULT_TITLE) found.push({ rule: "title", nodes: 1, targets: [title === "" ? "empty title" : "the layout default"] });
    // Last: it opens a menu, and everything above reads the page as it was.
    found.push(...listed("target-size", await withoutEquivalent(page, small)));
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

/** Loads a row of e2e/routes.ts and waits until it has drawn: the right URL, the row's loaded content, no skeleton left. */
export async function visit(page: Page, row: PageDef) {
  await page.goto(row.path);
  await expect(page).toHaveURL((url) => url.pathname === row.path);
  for (const text of row.ready) await expect(page.locator("#content, main").getByText(text).first(), `${row.name} has loaded "${text}"`).toBeAttached();
  await expect(page.locator(".animate-pulse")).toHaveCount(0);
  // The server sends the sign-in card faded out; hydration shows it. Read before that, its contrast is meaningless.
  if (row.name === "login") await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
}

/** Colour reading for the checks below, built in the page. A canvas does the parsing and the blending, so any colour syntax works. */
function paintKit() {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("no 2d context");
  const pixel = (colors: string[]) => {
    pen.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
    }
    return pen.getImageData(0, 0, 1, 1).data;
  };
  const light = (colors: string[]) => {
    const [r = 0, g = 0, b = 0] = [...pixel(["#fff", ...colors])].slice(0, 3).map((value) => {
      const part = value / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (one: string[], other: string[]) => {
    const [high, low] = [light(one), light(other)].sort((a, b) => b - a) as [number, number];
    return (high + 0.05) / (low + 0.05);
  };
  const seen = (color: string) => (pixel([color])[3] ?? 0) > 0;
  /** The background colours behind a node, outermost first. */
  const behind = (node: Element) => {
    const colors: string[] = [];
    for (let at = node.parentElement; at; at = at.parentElement) colors.unshift(getComputedStyle(at).backgroundColor);
    return colors;
  };
  const outline = (style: CSSStyleDeclaration) => (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 && seen(style.outlineColor) ? style.outlineColor : null);
  /** The box-shadow layers with a width of their own: a ring, not a drop shadow. */
  const rings = (shadow: string) =>
    shadow.split(/,(?![^(]*\))/).flatMap((layer) => {
      const color = layer.match(/[a-z-]+\([^)]*\)/)?.[0];
      if (!color || !seen(color)) return [];
      const [, , , spread = 0] = layer.replace(color, "").replace("inset", "").trim().split(/\s+/).map(parseFloat);
      return spread > 0 ? [{ layer: layer.trim(), color }] : [];
    });
  const look = (node: Element) => {
    const style = getComputedStyle(node);
    return {
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      shadow: style.boxShadow,
      border: `${style.borderTopWidth} ${style.borderTopColor} ${style.borderBottomWidth} ${style.borderBottomColor}`,
      fill: style.backgroundColor,
    };
  };
  /** A control and the three wrappers that may draw its focus for it (focus-within). */
  const chain = (node: Element) => {
    const nodes = [node];
    while (nodes.length < 4) {
      const up = nodes[nodes.length - 1]?.parentElement;
      if (!up || up === document.body) break;
      nodes.push(up);
    }
    return nodes;
  };
  const name = (node: Element) => {
    const label = node.getAttribute("aria-label") ?? (node as HTMLInputElement).labels?.[0]?.textContent ?? node.getAttribute("placeholder") ?? node.textContent ?? "";
    return `${node.tagName.toLowerCase()}[${label.trim().replace(/\s+/g, " ").slice(0, 40)}]`;
  };
  return { ratio, seen, behind, outline, rings, look, chain, name };
}

/**
 * Non-text contrast (WCAG 1.4.11) of the text fields and selects inside `root`: the resting border (or the fill, when that
 * is what shows the field) and whatever changes on focus, each against what is behind it, at 3:1.
 */
export async function nontextContrast(root: Locator): Promise<Finding[]> {
  const page = root.page();
  const still = await page.addStyleTag({ content: STILL });
  await page.mouse.move(0, 0);
  const kit = await page.evaluateHandle(paintKit);
  try {
    const targets = await root.evaluate((box, paint) => {
      const FIELDS = "input:not([type=checkbox], [type=radio], [type=file], [type=hidden], [type=submit], [type=button], [type=reset], [type=range], [type=color]), textarea, select";
      const fields = [...(box.matches(FIELDS) ? [box] : []), ...box.querySelectorAll(FIELDS)] as HTMLInputElement[];
      const failed: string[] = [];
      const say = (field: Element, aspect: string, value: number) => failed.push(`${paint.name(field)} ${aspect} ${value.toFixed(2)}:1`);
      for (const field of fields) {
        const size = field.getBoundingClientRect();
        if (field.disabled || size.width <= 1 || size.height <= 1 || getComputedStyle(field).visibility !== "visible" || field.closest(".sr-only, [inert]")) continue;
        (document.activeElement as HTMLElement | null)?.blur();
        const nodes = paint.chain(field);
        const rest = nodes.map(paint.look);
        const style = getComputedStyle(field);
        const outside = paint.behind(field);
        const borders = (["Top", "Right", "Bottom", "Left"] as const)
          .filter((side) => style[`border${side}Style`] !== "none" && parseFloat(style[`border${side}Width`]) > 0 && paint.seen(style[`border${side}Color`]))
          .map((side) => paint.ratio([...outside, style[`border${side}Color`]], outside));
        const resting = Math.max(...borders, paint.ratio([...outside, style.backgroundColor], outside));
        const options: FocusOptions & { focusVisible?: boolean } = { preventScroll: true, focusVisible: true };
        field.focus(options);
        // Behind a modal dialog nothing takes focus, so there is nothing to measure.
        if (document.activeElement !== field) continue;
        if (borders.length > 0 && resting < 3) say(field, "border", resting);
        const cues = nodes.flatMap((node, index) => {
          const now = getComputedStyle(node);
          const was = rest[index]!;
          const next = paint.look(node);
          const back = paint.behind(node);
          const against = (color: string) => paint.ratio([...back, color], back);
          const found: number[] = [];
          const line = paint.outline(now);
          if (line && next.outline !== was.outline) found.push(against(line));
          const before = new Set(paint.rings(was.shadow).map((ring) => ring.layer));
          for (const ring of paint.rings(now.boxShadow)) if (!before.has(ring.layer)) found.push(against(ring.color));
          if (next.border !== was.border && parseFloat(now.borderTopWidth) > 0) found.push(against(now.borderTopColor));
          if (next.fill !== was.fill) found.push(paint.ratio([...back, next.fill], [...back, was.fill]));
          return found;
        });
        const focused = Math.max(1, ...cues);
        if (focused < 3) say(field, "focus", focused);
        field.blur();
      }
      return failed;
    }, kit);
    return targets.length > 0 ? [{ rule: "nontext-contrast", nodes: targets.length, targets }] : [];
  } finally {
    await still.evaluate((node) => (node as ChildNode).remove());
  }
}

const listed = (rule: string, targets: string[]): Finding[] => (targets.length > 0 ? [{ rule, nodes: targets.length, targets }] : []);

/**
 * Tabs from the top of the page, at most `stops` times. At each stop: an outline or ring appeared (focus-visible), the
 * centre is not covered (focus-obscured, 2.4.11), and the ring is 3:1 against what is behind it in both themes
 * (nontext-contrast). Tab that stays put or goes back to a stop other than the first is focus-trap.
 * `complete` says the walk came round before `stops` ran out.
 */
export async function focusWalk(page: Page, stops: number): Promise<{ light: Finding[]; dark: Finding[]; walked: number; complete: boolean }> {
  const still = await page.addStyleTag({ content: STILL });
  await page.mouse.move(0, 0);
  const kit = await page.evaluateHandle(paintKit);
  const walk = await page.evaluateHandle((paint) => {
    // The dev server's own overlay is not part of the app.
    for (const node of document.querySelectorAll("nextjs-portal")) node.remove();
    (document.activeElement as HTMLElement | null)?.blur();
    const rest = new Map([...document.querySelectorAll("*")].map((node) => [node, paint.look(node)]));
    // Moves where Tab starts from to the top, whatever took focus on load.
    const start = document.createElement("span");
    start.tabIndex = -1;
    document.body.prepend(start);
    start.focus();
    return { rest, start, seen: [] as Element[], repeats: 0 };
  }, kit);
  const hidden: string[] = [];
  const covered: string[] = [];
  const trapped: string[] = [];
  const pale = { light: [] as string[], dark: [] as string[] };
  let walked = 0;
  let complete = false;
  try {
    for (let press = 0; press < stops && !complete; press += 1) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(
        ({ paint, state }) => {
          state.start.remove();
          const at = document.activeElement;
          if (!at || at === document.body) return { end: "round" as const };
          const name = paint.name(at);
          if (at === state.seen[state.seen.length - 1]) {
            // A native date or time input takes several Tabs of its own. No control needs eight.
            state.repeats += 1;
            return { end: state.repeats < 8 ? ("inside" as const) : ("stuck" as const), name };
          }
          state.repeats = 0;
          if (at === state.seen[0]) return { end: "round" as const };
          if (state.seen.includes(at)) return { end: "loop" as const, name };
          state.seen.push(at);
          const cues = paint.chain(at).flatMap((node) => {
            const style = getComputedStyle(node);
            const was = state.rest.get(node);
            const found: { node: Element; ring: number | null }[] = [];
            if (paint.outline(style) && paint.look(node).outline !== was?.outline) found.push({ node, ring: null });
            const before = new Set(paint.rings(was?.shadow ?? "none").map((ring) => ring.layer));
            paint.rings(style.boxShadow).forEach((ring, index) => {
              if (!before.has(ring.layer)) found.push({ node, ring: index });
            });
            return found;
          });
          const strength = () =>
            Math.max(
              ...cues.map(({ node, ring }) => {
                const style = getComputedStyle(node);
                const color = ring === null ? style.outlineColor : (paint.rings(style.boxShadow)[ring]?.color ?? "transparent");
                const back = paint.behind(node);
                return paint.ratio([...back, color], back);
              }),
            );
          const light = cues.length > 0 ? strength() : null;
          const root = document.documentElement;
          const swapped = root.classList.replace("light", "dark");
          const dark = cues.length > 0 ? strength() : null;
          if (swapped) root.classList.replace("dark", "light");
          // A visually hidden input is shown by its label, so look there.
          const size = at.getBoundingClientRect();
          const shown = size.width <= 1 || size.height <= 1 ? (at.closest("label") ?? at.parentElement ?? at) : at;
          const box = shown.getClientRects()[0];
          const hit = box ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) : null;
          return { end: null, name, visible: cues.length > 0, covered: !hit || !shown.contains(hit), light, dark };
        },
        { paint: kit, state: walk },
      );
      if (stop.end === "inside") continue;
      if (stop.end !== null) {
        complete = true;
        if (stop.end !== "round") trapped.push(`${stop.name} ${stop.end === "stuck" ? "keeps focus" : "comes round early"}`);
        continue;
      }
      walked += 1;
      if (!stop.visible) hidden.push(stop.name);
      if (stop.covered) covered.push(stop.name);
      for (const theme of ["light", "dark"] as const) {
        const value = stop[theme];
        if (value !== null && value < 3) pale[theme].push(`${stop.name} ring ${value.toFixed(2)}:1`);
      }
    }
  } finally {
    await still.evaluate((node) => (node as ChildNode).remove());
  }
  const light = [...listed("focus-visible", hidden), ...listed("focus-obscured", covered), ...listed("focus-trap", trapped), ...listed("nontext-contrast", pale.light)];
  return { light, dark: listed("nontext-contrast", pale.dark), walked, complete };
}

/**
 * The keyboard contract of an open dialog or sheet. A modal one keeps focus through Shift+Tab and 20 Tabs. Esc closes it,
 * pressed from inside it. Then focus is back on `opener`.
 */
export async function dialogKeys(page: Page, { dialog, opener, modal }: { dialog: Locator; opener: Locator; modal: boolean }): Promise<Finding[]> {
  await expect(dialog).toBeVisible();
  const start = await page.evaluateHandle(() => document.activeElement);
  const trapped: string[] = [];
  if (modal) {
    for (const key of ["Shift+Tab", ...Array<string>(20).fill("Tab")]) {
      await page.keyboard.press(key);
      // Body is the browser's own toolbar, which a native modal dialog does let Tab reach.
      const outside = await dialog.evaluate((box) => {
        const at = document.activeElement;
        return at && at !== document.body && !box.contains(at) ? `${at.tagName.toLowerCase()} ${(at.getAttribute("aria-label") ?? at.textContent ?? "").trim().slice(0, 40)}` : null;
      });
      if (outside) {
        trapped.push(`${key} leaves the dialog for ${outside}`);
        break;
      }
    }
  }
  // Back to where it opened, or the first control inside, so Esc is pressed where a keyboard user would be.
  await dialog.evaluate((box, from) => {
    const inside = from instanceof HTMLElement && from.isConnected && box.contains(from) ? from : box.querySelector<HTMLElement>("input, button:not(:disabled), a[href]");
    inside?.focus();
  }, start);
  await page.keyboard.press("Escape");
  const closed = await expect(dialog)
    .toBeHidden({ timeout: 2000 })
    .then(() => true, () => false);
  if (!closed) return listed("focus-trap", [...trapped, "Esc does not close it"]);
  const returned = await expect(opener)
    .toBeFocused({ timeout: 2000 })
    .then(() => true, () => false);
  const now = returned ? "" : await page.evaluate(() => document.activeElement?.tagName.toLowerCase() ?? "nothing");
  return [...listed("focus-trap", trapped), ...listed("focus-return", returned ? [] : [`focus is on ${now}, not the opener`])];
}
