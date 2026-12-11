import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, reset } from "./helpers";
import { accountButton } from "./routes";

// WCAG 2.4.11, 2.2.1 and 1.4.13. Axe reads none of them, so each has its own check here.
test.beforeEach(async ({ page }) => {
  await reset(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** The toast's own dark box, not the full live region. */
const toastBox = (page: Page) => page.getByRole("status").locator("> div").first();
const undo = (scope: Page | Locator) => scope.getByRole("button", { name: "Undo", exact: true });

/** How many pixels of the two boxes' heights overlap, 0 when they sit apart. */
async function covered(a: Locator, b: Locator): Promise<number> {
  const [one, two] = await Promise.all([a.boundingBox(), b.boundingBox()]);
  if (!one || !two) return -1;
  const across = Math.min(one.x + one.width, two.x + two.width) - Math.max(one.x, two.x);
  const down = Math.min(one.y + one.height, two.y + two.height) - Math.max(one.y, two.y);
  return across > 0 && down > 0 ? Math.round(down) : 0;
}

/** One macrotask on a channel the fake clock does not touch, so React has committed what a timer set. */
const committed = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => done();
        channel.port2.postMessage(null);
      }),
  );

async function forward(page: Page, ms: number) {
  await page.clock.fastForward(ms);
  await committed(page);
}

/**
 * Stops the page's clock, so a toast counts down only when a test moves it. Needs `page.clock.install()` before the first
 * page load. Call it just before the action that raises the toast. The minute only keeps the stop out of the page's past.
 */
const stopClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);

/** `expect.poll` for a stopped clock. Answers from the server reach the page on zero-delay timers, so each look steps it a little. */
const ticking = <T>(page: Page, read: () => T | Promise<T>) =>
  expect.poll(async () => {
    await page.clock.runFor(20);
    return read();
  });

const shows = (page: Page, target: Locator) => ticking(page, () => target.isVisible()).toBe(true);

async function deleteChat(scope: Page | Locator, page: Page, title: string) {
  await scope.getByRole("button", { name: `Actions for ${title}` }).click();
  await stopClock(page);
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await shows(page, undo(page));
}

for (const width of [1440, 375]) {
  const height = width < 768 ? 812 : 900;

  test(`the toast sits above the review action bar at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await login(page, "admin");
    await page.goto("/admin/queue/queue-annex");
    const approve = page.getByRole("button", { name: /^Approve/ });
    await expect(approve).toBeVisible();
    await stopClock(page);
    await approve.click();
    await ticking(page, () => page.url()).not.toMatch(/queue-annex$/);
    await shows(page, undo(page));
    const bar = approve.locator("..");
    await shows(page, bar);
    await ticking(page, () => covered(toastBox(page), bar)).toBe(0);
  });

  test(`the toast sits above the composer at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await login(page, "faculty");
    await page.goto("/chat/thread-ecosystems");
    const composer = page.locator('[data-mp-id="composer"]');
    await expect(composer).toBeVisible();
    if (width < 768) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await deleteChat(page.getByRole("dialog", { name: "Menu" }), page, "Attendance policy");
      await page.keyboard.press("Escape");
      await ticking(page, () => page.getByRole("dialog", { name: "Menu" }).count()).toBe(0);
    } else await deleteChat(page.locator('[data-mp-id="sidebar"]'), page, "Attendance policy");
    await ticking(page, () => covered(toastBox(page), composer)).toBe(0);
  });
}

for (const width of [1440, 900]) {
  test(`the toast sits above the Space tool pill and history pill at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install();
    await login(page, "faculty");
    await page.goto("/space/board-ecosystems");
    await page.getByRole("listbox", { name: "Slides" }).getByRole("option").first().click();
    await stopClock(page);
    await page.keyboard.press("Delete");
    await shows(page, undo(page.getByRole("status")));
    for (const pill of [page.getByRole("toolbar", { name: "Canvas tools" }), page.getByRole("group", { name: "History and zoom" })]) {
      await ticking(page, () => covered(toastBox(page), pill)).toBe(0);
    }
  });
}

test("the toast moves off a control that has focus", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.install();
  await login(page, "faculty");
  await page.goto("/kit");
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await expect(approve).toBeVisible();
  await stopClock(page);
  await approve.click();
  await shows(page, undo(page));
  // A shorter window puts the button that still has focus where the toast is.
  const box = (await approve.boundingBox())!;
  await page.setViewportSize({ width: 375, height: Math.round(box.y + box.height) + 24 });
  await expect(approve).toBeFocused();
  await ticking(page, () => covered(toastBox(page), approve)).toBe(0);
});

for (const hold of ["pointer", "focus"] as const) {
  test(`an Undo toast waits while the ${hold} is on it, then leaves`, async ({ page }) => {
    await page.clock.install();
    await login(page, "faculty");
    await page.goto("/chat");
    await deleteChat(page.locator('[data-mp-id="sidebar"]'), page, "Attendance policy");
    if (hold === "pointer") await toastBox(page).hover();
    else await undo(page).focus();
    await committed(page);
    await forward(page, 30_000);
    await expect(undo(page)).toBeVisible();
    if (hold === "pointer") await page.mouse.move(0, 0);
    else await undo(page).blur();
    await committed(page);
    await forward(page, 6_000);
    await expect(undo(page)).toHaveCount(0);
  });
}

test("one key reaches Undo, its ring shows, and focus goes back afterwards", async ({ page }) => {
  await page.clock.install();
  await login(page, "faculty");
  await page.goto("/chat");
  await deleteChat(page.locator('[data-mp-id="sidebar"]'), page, "Attendance policy");
  await expect(page.getByRole("status").filter({ has: undo(page) })).toContainText(/Press (Alt|Option)\+T for Undo\./);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.focus();
  await page.keyboard.press("Alt+t");
  await expect(undo(page)).toBeFocused();
  await expect(composer).toHaveValue("");
  // Reduced motion gives the ring a tiny transition, so read it until it has landed.
  const ring = () => undo(page).evaluate((button) => `${getComputedStyle(button).outlineStyle} ${getComputedStyle(button).outlineWidth}`);
  await expect.poll(ring).toBe("solid 2px");
  const seen = await undo(page).evaluate((button) => ({
    ring: getComputedStyle(button).outlineColor,
    behind: getComputedStyle(button.parentElement ?? button).backgroundColor,
  }));
  expect(seen.ring, "the ring is not the toast's own colour").not.toBe(seen.behind);
  await page.keyboard.press("Enter");
  // The toast is used up, so the rest runs on a moving clock.
  await page.clock.resume();
  await expect(page.locator('[data-mp-id="sidebar"]').getByRole("link", { name: "Attendance policy" })).toBeVisible();
  await expect(composer).toBeFocused();
  await accountButton(page.locator('[data-mp-id="sidebar"]')).click();
  await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" }).getByText("Move to Undo")).toBeVisible();
});

for (const { opener, dialog } of [
  { opener: "Delete permanently", dialog: /permanently\?$|^Delete/ },
  { opener: "Invite person", dialog: /^Invite person$/ },
]) {
  test(`Undo stays usable when "${opener}" opens a dialog over it`, async ({ page }) => {
    await page.clock.install();
    await login(page, "faculty");
    await page.goto("/kit");
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    await expect(approve).toBeVisible();
    await stopClock(page);
    await approve.click();
    await shows(page, undo(page));
    await page.getByRole("button", { name: opener, exact: true }).first().click();
    const open = page.getByRole("dialog", { name: dialog });
    await expect(open).toBeVisible();
    await undo(open).click({ timeout: 3000 });
    await expect(open.getByRole("status")).toContainText("Approval undone.");
    // The dialog closes and the toast goes back to the page.
    await page.keyboard.press("Escape");
    await expect(open).toBeHidden();
    await expect(page.getByRole("status").getByText("Approval undone.")).toBeVisible();
  });
}

test("a focused control is clear of the phone header and the wrapped review bar", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await login(page, "admin");
  await page.goto("/admin/queue/queue-annex");
  const bar = page.getByRole("button", { name: /^Approve/ }).locator("..");
  await expect(bar).toBeVisible();
  const header = page.getByRole("button", { name: "Open menu" }).locator("..");
  const clear = async (control: Locator, what: string) => {
    await expect(control, what).toBeFocused();
    const [at, top, bottom] = await Promise.all([control.boundingBox(), header.boundingBox(), bar.boundingBox()]);
    expect(at!.y, `${what}: under the header`).toBeGreaterThanOrEqual(top!.y + top!.height);
    expect(at!.y + at!.height, `${what}: under the bar`).toBeLessThanOrEqual(bottom!.y);
  };
  // Up: the button is behind the header when Shift+Tab reaches it.
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  await page.getByRole("button", { name: "Zoom in" }).focus();
  await zoomOut.evaluate((button) => window.scrollBy(0, button.getBoundingClientRect().top - 8));
  await page.keyboard.press("Shift+Tab");
  await clear(zoomOut, "Shift+Tab");
  // Down: the field is behind the bar when Tab reaches it, 100 px above the window's foot.
  const grade = page.getByLabel("Grade", { exact: true });
  await page.getByLabel("Subject").focus();
  await grade.evaluate((field) => window.scrollBy(0, field.getBoundingClientRect().bottom - window.innerHeight + 100));
  await page.keyboard.press("Tab");
  await clear(grade, "Tab");
});

test("the source preview stays while the pointer is on it", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/chat/thread-ecosystems");
  const marker = page.getByRole("button", { name: /^Source 1, / });
  await marker.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeVisible();
  // Placed under the marker. Reduced motion takes one frame to get it there.
  await expect.poll(async () => (await tip.boundingBox())?.y).toBeGreaterThan((await marker.boundingBox())!.y);
  const box = (await tip.boundingBox())!;
  // A slanted path across the gap, one small step at a time, then along the preview.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 40 });
  await expect(tip).toBeVisible();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4, { steps: 10 });
  await expect(tip).toBeVisible();
  await page.mouse.move(1, 1);
  await expect(tip).toHaveCount(0);
  // Keyboard focus keeps it, whatever the pointer does.
  await marker.press("Shift");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(marker).toBeFocused();
  await expect(tip).toBeVisible();
  await marker.hover();
  await page.mouse.move(1, 1);
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
});
