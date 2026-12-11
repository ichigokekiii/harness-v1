import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

// The command palette's search of documents, people and tickets. School scoping is also checked, row by row, in scripts/verify-fixtures.ts.
test.beforeEach(async ({ page }) => {
  await reset(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const group = (page: Page, name: string) => palette(page).getByRole("group", { name, exact: true });
const box = (page: Page) => palette(page).getByRole("combobox");
const found = (page: Page, path: string) => page.waitForResponse((response) => response.url().endsWith(`/api/harness/${path}`));

async function openPalette(page: Page) {
  await expect(page.locator('[data-mp-id="sidebar"]').getByRole("button", { name: /^Search/ })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+K");
  await expect(box(page)).toBeFocused();
}

/** Arrow down until `option` is the active one. */
async function arrowTo(page: Page, option: Locator) {
  await expect(option).toBeAttached();
  const count = await palette(page).getByRole("option").count();
  for (let step = 0; step < count && (await option.getAttribute("aria-selected")) !== "true"; step += 1) await page.keyboard.press("ArrowDown");
  await expect(option).toHaveAttribute("aria-selected", "true");
}

test("a teacher finds a document with the keyboard alone and Enter opens it", async ({ page }) => {
  await login(page, "faculty");
  await openPalette(page);
  await expect(box(page)).toHaveAccessibleName("Search pages, chats and documents");
  // Both searches have answered before the arrows start, so the list no longer moves under them.
  const answers = Promise.all([found(page, "search?q=lab%20safety"), found(page, "threads?q=lab%20safety")]);
  await page.keyboard.type("lab safety");
  await answers;
  const document = group(page, "Documents").getByRole("option", { name: /Sample Lab Safety/ });
  await arrowTo(page, document);
  await expect(group(page, "Chats")).toBeVisible();
  await expect(group(page, "People")).toHaveCount(0);
  await expect(group(page, "Tickets")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/library\/doc-safety$/);
  await expect(palette(page)).toHaveCount(0);
});

test("an admin's results are grouped, and a waiting sign-up opens on its tab from the People page itself", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/people");
  await expect(page.getByText("mira@sampleacademy.test").filter({ visible: true })).toBeVisible();
  await openPalette(page);
  await expect(box(page)).toHaveAccessibleName("Search documents, people and tickets");
  await page.keyboard.type("sample");
  for (const name of ["Documents", "People", "Tickets"]) await expect(group(page, name)).toBeVisible();
  await expect(group(page, "Chats")).toHaveCount(0);
  await box(page).fill("juan");
  await arrowTo(page, group(page, "People").getByRole("option", { name: /Juan Demo/ }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/people\?tab=pending$/);
  await expect(page.getByText("juan@sampleacademy.test").filter({ visible: true })).toBeVisible();
  await openPalette(page);
  await page.keyboard.type("Retire attendance");
  await arrowTo(page, group(page, "Tickets").getByRole("option", { name: /Retire attendance memo 2024/ }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/admin\/tickets$/);
});

test("a super admin finds a person in a school and gets no tickets", async ({ page }) => {
  await login(page, "superadmin");
  await openPalette(page);
  await expect(box(page)).toHaveAccessibleName("Search pages, documents and people");
  await page.keyboard.type("attendance");
  await expect(group(page, "Documents").getByRole("option", { name: /North Demo Attendance Policy/ })).toBeVisible();
  await expect(group(page, "Tickets")).toHaveCount(0);
  await box(page).fill("Ben Placeholder");
  await arrowTo(page, group(page, "People").getByRole("option", { name: /Ben Placeholder/ }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/super-admin\/institutions\/inst-north$/);
});

test("it says it is searching, not that nothing matches, until the answer is in", async ({ page }) => {
  await login(page, "admin");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/harness/search?*", async (route) => {
    await held;
    await route.continue();
  });
  await openPalette(page);
  await page.keyboard.type("juan");
  await expect(palette(page).getByText("Searching…")).toBeVisible();
  await expect(palette(page).getByText("Nothing matches that.")).toHaveCount(0);
  release();
  await expect(group(page, "People").getByRole("option", { name: /Juan Demo/ })).toBeVisible();
});

test("the search route answers for the signed-in school only", async ({ page }) => {
  const search = async (q: string) => {
    const response = await page.request.get(`/api/harness/search?q=${encodeURIComponent(q)}`);
    return { status: response.status(), body: (await response.json()) as Record<"documents" | "people" | "tickets", { id: string }[]> };
  };
  await page.context().clearCookies();
  expect((await search("sample")).status).toBe(401);
  await login(page, "admin-north");
  for (const term of ["Sample Lab Safety", "Mira Sample", "Retire attendance memo 2024"]) {
    expect((await search(term)).body).toEqual({ documents: [], people: [], tickets: [] });
  }
  await login(page, "faculty");
  const teacher = (await search("Mira Sample")).body;
  expect([teacher.people, teacher.tickets]).toEqual([[], []]);
  expect((await search("North Demo")).body.documents).toEqual([]);
});
