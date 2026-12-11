import { expect, test, type Locator, type Page } from "@playwright/test";
import { roles } from "../src/lib/domain";
import { dialogKeys, expectKnown, focusWalk, login, reset, visit } from "./helpers";
import { accountButton, accountOf, keysState, pages, states, walkState } from "./routes";

test.beforeEach(async ({ page }) => {
  await reset(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const row of pages) {
  test(`${row.name} (${row.path}): every Tab stop shows, uncovered`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    if (row.as !== "public") await login(page, row.as);
    await visit(page, row);
    const walk = await focusWalk(page, 200);
    expect(walk.walked, "Tab reached something").toBeGreaterThan(0);
    expect(walk.complete, "the walk came round within 200 stops").toBe(true);
    expectKnown(walk.light, { page: row.name, theme: "light", state: walkState });
    expectKnown(walk.dark, { page: row.name, theme: "dark", state: walkState });
  });
}

for (const state of states) {
  const { dialog } = state;
  if (!dialog) continue;
  test(`${state.name}: Esc closes it and focus returns${dialog.modal ? ", and Tab stays inside" : ""}`, async ({ page }) => {
    const row = pages.find((item) => item.name === state.on)!;
    const width = state.width ?? 1440;
    await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
    await login(page, row.as);
    await visit(page, row);
    await (dialog.open ?? state.open)(page);
    const found = await dialogKeys(page, { dialog: state.shows(page), opener: dialog.opener(page), modal: dialog.modal });
    expectKnown(found, { page: state.on, theme: "light", state: keysState(state.name) });
  });
}

const drawer = (page: Page) => page.getByRole("dialog", { name: "Menu" });
const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const help = (page: Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });
const sidebar = (page: Page) => page.locator('[data-mp-id="sidebar"]');

async function openDrawer(page: Page, path: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, "faculty");
  await page.goto(path);
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(drawer(page)).toBeVisible();
}

async function openHelp(page: Page, scope: Locator) {
  await accountButton(scope).click();
  await scope.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
  await expect(help(page)).toBeVisible();
}

test.describe("Dialogs", () => {
  test("the palette is a combobox whose arrows move the active option", async ({ page }) => {
    await login(page, "faculty");
    await expect(sidebar(page).getByRole("link", { name: "New chat" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+K");
    const box = palette(page).getByRole("combobox", { name: "Search pages, chats and documents" });
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute("aria-expanded", "true");
    const list = palette(page).getByRole("listbox");
    await expect(box).toHaveAttribute("aria-controls", (await list.getAttribute("id")) ?? "no list");
    const options = list.getByRole("option");
    // The chats have arrived, so the list is long enough to scroll.
    await expect(list.getByRole("option", { name: /Lab safety rules/ })).toBeAttached();
    const active = async (index: number) => {
      await expect(box).toHaveAttribute("aria-activedescendant", (await options.nth(index).getAttribute("id")) ?? "no option");
      await expect(options.nth(index)).toHaveAttribute("aria-selected", "true");
      await expect(list.locator('[aria-selected="true"]')).toHaveCount(1);
      await expect(options.nth(index)).toBeInViewport({ ratio: 1 });
    };
    await active(0);
    const last = (await options.count()) - 1;
    for (let step = 0; step < last; step += 1) await page.keyboard.press("ArrowDown");
    await active(last);
    await page.keyboard.press("ArrowUp");
    await active(last - 1);
    await box.fill("no such sample words");
    await expect(box).toHaveAttribute("aria-expanded", "false");
    await expect(box).not.toHaveAttribute("aria-activedescendant", /.*/);
    await expect(palette(page).getByText("Nothing matches that.")).toBeVisible();
    await box.fill("Library");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/library$/);
    await expect(palette(page)).toHaveCount(0);
  });

  test("a click on the scrim closes the palette and the drawer, and so does widening past the phone layout", async ({ page }) => {
    await openDrawer(page, "/chat");
    await page.mouse.click(350, 400);
    await expect(drawer(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Open menu" }).click();
    await drawer(page).getByRole("button", { name: /^Search/ }).click();
    await expect(drawer(page)).toHaveCount(0);
    await expect(palette(page)).toBeVisible();
    await page.mouse.click(10, 800);
    await expect(palette(page)).toHaveCount(0);
    // From the drawer's Search, focus goes back to the button that opened the drawer.
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(drawer(page)).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 812 });
    await expect(drawer(page)).toHaveCount(0);
    // Nothing is left inert behind a dialog that no longer shows.
    await sidebar(page).getByRole("link", { name: "Library" }).click();
    await expect(page).toHaveURL(/\/library$/);
  });

  test("in the drawer, Esc closes only the account menu or the rename box", async ({ page }) => {
    await openDrawer(page, "/chat");
    await accountButton(drawer(page)).click();
    await drawer(page).getByRole("menuitem", { name: "Settings" }).focus();
    await page.keyboard.press("Escape");
    await expect(drawer(page).getByRole("menuitem")).toHaveCount(0);
    await expect(accountButton(drawer(page))).toBeFocused();
    await expect(drawer(page)).toBeVisible();
    await drawer(page).getByRole("button", { name: "Actions for Grade 7 ecosystems" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await expect(drawer(page).getByRole("textbox", { name: "Chat name" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer(page).getByRole("link", { name: "Grade 7 ecosystems", exact: true })).toBeFocused();
    await expect(drawer(page)).toBeVisible();
  });

  test("deleting a chat from the drawer leaves Undo usable", async ({ page }) => {
    await openDrawer(page, "/chat");
    const chat = drawer(page).getByRole("link", { name: "Grade 7 ecosystems", exact: true });
    await drawer(page).getByRole("button", { name: "Actions for Grade 7 ecosystems" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(chat).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(chat).toBeVisible();
    await expect(drawer(page)).toBeVisible();
  });

  test("the narrow source sheet keeps Tab inside, closes on Esc and returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await login(page, "faculty");
    await page.goto("/chat/thread-ecosystems");
    const marker = page.getByRole("button", { name: /^Source 1,/ });
    await marker.click();
    const sheet = page.getByRole("dialog", { name: "Source" });
    await expect(sheet.getByText(/^Page \d+ of \d+$/)).toBeVisible();
    expect(await dialogKeys(page, { dialog: sheet, opener: marker, modal: true })).toEqual([]);
  });

  test("Esc in the palette leaves the source panel under it open", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/chat/thread-ecosystems");
    await page.getByRole("button", { name: /^Source 1,/ }).click();
    const panel = page.getByRole("dialog", { name: "Source" });
    await expect(panel).toBeVisible();
    await page.keyboard.press("ControlOrMeta+K");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });

  test("the review shortcut list gives focus back after a click inside it", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-worksheet");
    await expect(page.getByText("1 of 12")).toBeVisible();
    const zoom = page.getByRole("button", { name: "Zoom in" });
    for (const close of ["Escape", "Shift+Slash"]) {
      await zoom.focus();
      await page.keyboard.press("Shift+Slash");
      await help(page).getByText("Shortcuts pause while you type in a field.").click();
      await page.keyboard.press(close);
      await expect(help(page)).toHaveCount(0);
      await expect(zoom).toBeFocused();
    }
  });
});

test.describe("Help", () => {
  for (const role of roles) {
    for (const width of [1440, 375]) {
      test(`${role} at ${width}: Keyboard shortcuts sits between Settings and Log out on every page`, async ({ page }) => {
        test.setTimeout(180_000);
        await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
        await login(page, accountOf[role]);
        const rows = pages.filter((row) => row.as === accountOf[role]);
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          await visit(page, row);
          const scope = width < 768 ? drawer(page) : sidebar(page);
          if (width < 768) await page.getByRole("button", { name: "Open menu" }).click();
          await accountButton(scope).click();
          const menu = scope.getByRole("menu").filter({ hasText: "Log out" });
          await expect(menu.getByRole("menuitem"), row.name).toHaveText(["Settings", "Keyboard shortcuts", "Log out"]);
          // Not under the page: a trial click fails when something else would take it.
          await menu.getByRole("menuitem", { name: "Keyboard shortcuts" }).click({ trial: true, timeout: 5000 });
        }
      });
    }
  }

  const keys = (page: Page, group: string) => help(page).getByRole("region", { name: group }).locator("dt");

  test("lists the keys that work anywhere, per role", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library");
    await openHelp(page, sidebar(page));
    await expect(keys(page, "Anywhere")).toHaveText(["Search", "Show or hide the sidebar", "Move to Undo", "New chat"]);
    await expect(help(page).getByRole("region")).toHaveCount(1);
    await help(page).getByRole("button", { name: "Close" }).click();
    await expect(help(page)).toHaveCount(0);
    await expect(accountButton(sidebar(page))).toBeFocused();
    await login(page, "admin");
    await page.goto("/admin/documents");
    await openHelp(page, sidebar(page));
    await expect(keys(page, "Anywhere")).toHaveText(["Search", "Show or hide the sidebar", "Move to Undo"]);
  });

  test("adds the review keys on a review page, and they pause behind it", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-worksheet");
    await expect(page.getByText("1 of 12")).toBeVisible();
    await openHelp(page, sidebar(page));
    await expect(keys(page, "Review")).toHaveText(["Approve and open the next page", "Reject, then choose a reason", "Needs transcription", "Next page", "Previous page", "Show or hide this list"]);
    await expect(help(page).getByRole("region", { name: "Review" }).locator("dd")).toHaveText(["A", "R", "N", "J", "K", "?"]);
    await page.keyboard.press("j");
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
    await expect(page).toHaveURL(/queue-worksheet$/);
  });

  test("adds the board keys on a board, and they pause behind it", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/space/board-ecosystems");
    const slides = page.getByRole("listbox", { name: "Slides" }).getByRole("option");
    await slides.first().click();
    const count = await slides.count();
    await openHelp(page, sidebar(page));
    for (const group of ["Anywhere", "Tools", "Camera", "Edit", "View"]) await expect(help(page).getByRole("region", { name: group })).toBeVisible();
    await page.keyboard.press("Delete");
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
    await expect(accountButton(sidebar(page))).toBeFocused();
    await expect(slides).toHaveCount(count);
    await expect(slides.first()).toHaveAttribute("aria-selected", "true");
  });

  test("on a phone board it lists no board key and no sidebar key", async ({ page }) => {
    await openDrawer(page, "/space/board-ecosystems");
    await openHelp(page, drawer(page));
    // A phone board takes no key of its own, and there is no sidebar to show.
    await expect(help(page).getByRole("region")).toHaveCount(1);
    await expect(keys(page, "Anywhere")).toHaveText(["Search", "Move to Undo", "New chat"]);
  });

  test("opens over the phone drawer and gives focus back inside it", async ({ page }) => {
    await openDrawer(page, "/chat");
    await openHelp(page, drawer(page));
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await expect(accountButton(drawer(page))).toBeFocused();
  });
});

// 3.3.8 Accessible Authentication: a password manager or a paste can fill the sign-in form.
test("the login form takes a pasted password and names its fields for autofill", async ({ page }) => {
  await page.goto("/login");
  const username = page.getByLabel("Username");
  const password = page.getByLabel("Password");
  await expect(username).toHaveAttribute("autocomplete", "username");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await expect(page.locator('[data-mp-id="login-form"]')).toHaveCSS("opacity", "1");
  await username.fill("pasted sample words");
  await username.press("ControlOrMeta+a");
  await username.press("ControlOrMeta+c");
  await password.press("ControlOrMeta+v");
  await expect(password).toHaveValue("pasted sample words");
});

test.describe("Menus and tabs", () => {
  /** What Tab or Shift+Tab reaches from `from`, with no menu open. */
  async function neighbour(page: Page, from: Locator, key: "Tab" | "Shift+Tab") {
    await from.focus();
    await page.keyboard.press(key);
    return page.evaluateHandle(() => document.activeElement);
  }
  const isFocused = (page: Page, node: unknown) => page.evaluate((element) => element === document.activeElement, node);

  test("every tab names the panel it controls", async ({ page }) => {
    const screens = [
      { as: "admin", path: "/admin/people" },
      { as: "admin", path: "/admin/tickets" },
      { as: "admin", path: "/admin/queue" },
      { as: "superadmin", path: "/super-admin/accounts" },
      { as: "faculty", path: "/library" },
    ];
    for (const { as, path } of screens) {
      await login(page, as);
      await page.goto(path);
      const tabs = page.getByRole("tab");
      const panel = page.getByRole("tabpanel");
      await expect(panel, path).toHaveCount(1);
      const id = (await panel.getAttribute("id")) ?? "no panel id";
      expect(await tabs.count(), path).toBeGreaterThan(1);
      for (const tab of await tabs.all()) await expect(tab, path).toHaveAttribute("aria-controls", id);
      await expect(panel, path).toHaveAttribute("aria-labelledby", (await page.getByRole("tab", { selected: true }).getAttribute("id")) ?? "no tab id");
    }
  });

  test("Home and End go to the first and last tab, and the panel follows", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/people");
    const tabs = page.getByRole("tablist", { name: "People" }).getByRole("tab");
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByRole("table", { name: "Active people" })).toBeVisible();
    await tabs.first().focus();
    await page.keyboard.press("End");
    await expect(tabs.last()).toBeFocused();
    await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
    await expect(panel).toHaveAccessibleName(/^Disabled/);
    await page.keyboard.press("Home");
    await expect(tabs.first()).toBeFocused();
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(panel).toHaveAccessibleName(/^Active/);
  });

  test("a row menu is one Tab stop: arrows move in it and Tab closes it", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/documents");
    const opener = page.getByRole("button", { name: "More actions for Sample Lab Safety" });
    await expect(opener).toBeVisible();
    const after = await neighbour(page, opener, "Tab");
    const before = await neighbour(page, opener, "Shift+Tab");
    const menu = page.getByRole("menu", { name: "More actions for Sample Lab Safety" });
    const items = menu.getByRole("menuitem");
    const open = async () => {
      await opener.focus();
      await page.keyboard.press("Enter");
      await expect(items.first()).toBeFocused();
    };
    await open();
    for (const item of await items.all()) await expect(item).toHaveAttribute("tabindex", "-1");
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(menu).toBeHidden();
    expect(await isFocused(page, after), "Tab goes on from the opener").toBe(true);
    await open();
    await page.keyboard.press("Shift+Tab");
    await expect(menu).toBeHidden();
    expect(await isFocused(page, before), "Shift+Tab goes back from the opener").toBe(true);
  });

  test("the account menu takes focus, moves by arrows and closes on Tab", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library");
    const account = accountButton(sidebar(page));
    const menu = sidebar(page).getByRole("menu");
    const items = menu.getByRole("menuitem");
    const open = async () => {
      await account.focus();
      await page.keyboard.press("Enter");
      await expect(items.first()).toBeFocused();
    };
    await open();
    await expect(items).toHaveText(["Settings", "Keyboard shortcuts", "Log out"]);
    for (const item of await items.all()) await expect(item).toHaveAttribute("tabindex", "-1");
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    await expect(sidebar(page).getByRole("button", { name: /^Switch to (dark|light) theme$/ })).toBeFocused();
    await open();
    await page.keyboard.press("Shift+Tab");
    await expect(menu).toHaveCount(0);
    await expect(account).not.toBeFocused();
    await open();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(account).toBeFocused();
  });

  test("the thumbs-down reasons work from the keyboard and focus stays on the thumb", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/chat/thread-ecosystems");
    const bad = page.getByRole("button", { name: "Bad answer" });
    await expect(bad).toHaveAttribute("aria-expanded", "false");
    const after = await neighbour(page, bad, "Tab");
    const menu = page.getByRole("menu", { name: "Why was it not helpful?" });
    const items = menu.getByRole("menuitem");
    const open = async () => {
      await bad.focus();
      await page.keyboard.press("Enter");
      await expect(items.first()).toBeFocused();
      await expect(bad).toHaveAttribute("aria-expanded", "true");
    };
    await open();
    for (const item of await items.all()) await expect(item).toHaveAttribute("tabindex", "-1");
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(bad).toBeFocused();
    await expect(bad).toHaveAttribute("aria-expanded", "false");
    await open();
    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    expect(await isFocused(page, after), "Tab goes on from the thumb").toBe(true);
    // The save is held, so the focus is read while it is still on its way.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/feedback", async (route) => {
      await held;
      await route.continue();
    });
    await open();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(bad).toHaveAttribute("aria-pressed", "true");
    await expect(bad).toHaveAttribute("aria-disabled", "true");
    await expect(bad).toBeFocused();
    release();
    await expect(page.getByRole("status").filter({ hasText: /^Thanks\.$/ })).toBeVisible();
    await expect(bad).not.toHaveAttribute("aria-disabled", "true");
    await expect(bad).toBeFocused();
    // Rated down, the thumb takes the rating back and opens nothing.
    await expect(bad).not.toHaveAttribute("aria-haspopup", /.*/);
    await expect(bad).not.toHaveAttribute("aria-expanded", /.*/);
  });
});
