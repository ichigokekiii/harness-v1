import { expect, test } from "@playwright/test";
import { dialogKeys, expectKnown, focusWalk, login, reset, visit } from "./helpers";
import { keysState, pages, states, walkState } from "./routes";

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
