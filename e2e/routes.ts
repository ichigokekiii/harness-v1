// The table of what gets audited. Plain data and type imports only, so a script outside the test runner can read it.
import type { Locator, Page } from "@playwright/test";
import type { Role } from "../src/lib/domain";
import type { Theme } from "./helpers";

/** Login usernames. */
export type Account = "faculty" | "admin" | "superadmin";
/** `ready`: text inside #content or main that is there only once the page's data has arrived. A heading or a missing skeleton also fits a page still loading, or one that failed. */
export type PageDef = { name: string; pattern: string; path: string; as: "public" | Account; ready: readonly string[] };

export const pages = [
  { name: "login", pattern: "/login", path: "/login", as: "public", ready: ["Log in"] },
  { name: "register", pattern: "/register", path: "/register", as: "public", ready: ["Create account"] },
  { name: "chat", pattern: "/chat", path: "/chat", as: "faculty", ready: ["Lab hours memo A (sample)"] },
  { name: "chat-thread", pattern: "/chat/[threadId]", path: "/chat/thread-ecosystems", as: "faculty", ready: ["A food web shows how energy moves"] },
  { name: "library", pattern: "/library", path: "/library", as: "faculty", ready: ["Sample Lab Safety"] },
  { name: "library-doc", pattern: "/library/[docId]", path: "/library/doc-ecosystems", as: "faculty", ready: ["Energy in an ecosystem."] },
  { name: "space", pattern: "/space", path: "/space", as: "faculty", ready: ["A grade 7 writing lesson", "45-minute lesson plan"] },
  { name: "space-board", pattern: "/space/[boardId]", path: "/space/board-ecosystems", as: "faculty", ready: ["Dialogue can show character"] },
  { name: "forms", pattern: "/forms", path: "/forms", as: "faculty", ready: ["Leave form (sample)"] },
  { name: "forms-detail", pattern: "/forms/[formId]", path: "/forms/form-leave", as: "faculty", ready: ["Employee name"] },
  { name: "settings", pattern: "/settings", path: "/settings", as: "faculty", ready: ["Demo Teacher"] },
  { name: "admin-home", pattern: "/admin", path: "/admin", as: "admin", ready: ["Waiting for review"] },
  { name: "admin-queue", pattern: "/admin/queue", path: "/admin/queue", as: "admin", ready: ["Grade 7 worksheet scan (sample)"] },
  { name: "admin-queue-item", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-worksheet", as: "admin", ready: ["Uploaded by Demo Registrar", "1 of 12"] },
  { name: "admin-queue-memo", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-memo", as: "admin", ready: ["Uploaded by Elena Demo", "2 of 12"] },
  { name: "admin-documents", pattern: "/admin/documents", path: "/admin/documents", as: "admin", ready: ["Sample Lab Safety"] },
  { name: "admin-people", pattern: "/admin/people", path: "/admin/people", as: "admin", ready: ["mira@sampleacademy.test"] },
  { name: "admin-tickets", pattern: "/admin/tickets", path: "/admin/tickets", as: "admin", ready: ["Retire attendance memo 2024"] },
  { name: "admin-audit", pattern: "/admin/audit", path: "/admin/audit", as: "admin", ready: ["Signed in as institution admin."] },
  { name: "eval", pattern: "/eval", path: "/eval", as: "admin", ready: ["Find the lab rule from the paper packet."] },
  { name: "admin-settings", pattern: "/settings", path: "/settings", as: "admin", ready: ["Demo Registrar"] },
  { name: "super-overview", pattern: "/super-admin", path: "/super-admin", as: "superadmin", ready: ["North Demo School + "] },
  { name: "super-accounts", pattern: "/super-admin/accounts", path: "/super-admin/accounts", as: "superadmin", ready: ["kai@example.test"] },
  { name: "super-institutions", pattern: "/super-admin/institutions", path: "/super-admin/institutions", as: "superadmin", ready: ["Demo Harbor"] },
  { name: "super-institution", pattern: "/super-admin/institutions/[id]", path: "/super-admin/institutions/inst-north", as: "superadmin", ready: ["Demo Harbor. Read only"] },
  { name: "super-audit", pattern: "/super-admin/audit", path: "/super-admin/audit", as: "superadmin", ready: ["Signed in as super admin."] },
  { name: "super-health", pattern: "/super-admin/health", path: "/super-admin/health", as: "superadmin", ready: ["Up for 23 of the last 24 hourly checks."] },
  { name: "super-settings", pattern: "/settings", path: "/settings", as: "superadmin", ready: ["Demo Operator"] },
] as const satisfies readonly PageDef[];

export type PageName = (typeof pages)[number]["name"];
/**
 * Something a person opens on a page. `open` runs on the loaded page of `on`, as that row's account, and confirms nothing.
 * `shows` is what it opened: the sweep checks it is still there around each audit, and measures the fields inside it.
 */
export type StateDef = {
  name: string;
  on: PageName;
  width?: number;
  /** Default both. A state another spec already audits in light is swept in dark only, under the same name. */
  themes?: readonly Theme[];
  open: (page: Page) => Promise<void>;
  shows: (page: Page) => Locator;
  /** A dialog or sheet: keyboard.spec checks Esc and focus return, and the Tab trap when it is `modal`. `open` replaces the state's own when that opens more than the dialog. */
  dialog?: { modal: boolean; opener: (page: Page) => Locator; open?: (page: Page) => Promise<void> };
};

const named = (name: string | RegExp) => (page: Page) => page.getByRole("dialog", { name });
const button = (name: string | RegExp) => (page: Page) => page.getByRole("button", { name });
const marker = button(/^Source 1,/);
const firstSlide = (page: Page) => page.getByRole("listbox", { name: "Slides" }).getByRole("option").first();
const searchRow = (page: Page) => page.locator('[data-mp-id="sidebar"]').getByRole("button", { name: /^Search/ });
const rowActions = button("More actions for Sample Lab Safety");
const rejectButton = button(/^Reject\s*R$/);
/** The account button at the foot of the sidebar or the menu drawer. Collapsed, it is named "DT, account for Demo Teacher". */
export const accountButton = (scope: Locator) => scope.getByRole("button", { name: /Demo (Teacher|Registrar|Operator)/ });
const sidebarAccount = (page: Page) => accountButton(page.locator('[data-mp-id="sidebar"]'));

async function openSpaceSheet(page: Page) {
  await firstSlide(page).click();
  await page.keyboard.press("Shift+Slash");
  await named("Keyboard shortcuts")(page).waitFor();
}

export const states: readonly StateDef[] = [
  {
    name: "palette",
    on: "chat",
    open: async (page) => {
      // On a phone Search is in the menu drawer.
      const menu = button("Open menu")(page);
      if (await menu.isVisible()) {
        await menu.click();
        await named("Menu")(page).getByRole("button", { name: /^Search/ }).click();
      } else await searchRow(page).click();
      await named("Command palette")(page).getByRole("option", { name: /Grade 7 ecosystems/ }).waitFor();
    },
    shows: named("Command palette"),
    dialog: { modal: true, opener: searchRow },
  },
  {
    // An admin's search fills all three record groups.
    name: "palette-results",
    on: "admin-home",
    // It opens from the sidebar, which a phone does not have.
    width: 1440,
    open: async (page) => {
      await searchRow(page).click();
      const dialog = named("Command palette")(page);
      await dialog.getByRole("combobox").fill("sample");
      for (const name of ["Documents", "People", "Tickets"]) await dialog.getByRole("group", { name, exact: true }).waitFor();
    },
    shows: named("Command palette"),
  },
  {
    // Shown until the account dismisses it, so a fresh sample store has it.
    name: "first-run-tips",
    on: "chat",
    open: async (page) => {
      await page.getByRole("region", { name: "Getting started" }).waitFor();
    },
    shows: (page) => page.getByRole("region", { name: "Getting started" }),
  },
  {
    name: "nav-drawer",
    on: "chat",
    width: 375,
    open: async (page) => {
      await button("Open menu")(page).click();
      await named("Menu")(page).getByRole("link", { name: "Grade 7 ecosystems", exact: true }).waitFor();
    },
    shows: named("Menu"),
    dialog: { modal: true, opener: button("Open menu") },
  },
  {
    name: "source-rail",
    on: "chat-thread",
    open: async (page) => {
      await marker(page).click();
      await named("Source")(page).getByText(/^Page \d+ of \d+$/).waitFor();
    },
    shows: named("Source"),
    // A side panel at this width. Its narrow, modal form is trapped in chat.spec.ts.
    dialog: { modal: false, opener: marker },
  },
  {
    name: "source-preview",
    on: "chat-thread",
    open: async (page) => {
      await marker(page).hover();
      await page.getByRole("tooltip").waitFor();
    },
    shows: (page) => page.getByRole("tooltip"),
  },
  {
    name: "confirm-delete",
    on: "admin-documents",
    open: async (page) => {
      await rowActions(page).click();
      await page.getByRole("menuitem", { name: "Delete permanently" }).click();
      await named(/^Delete .* permanently\?$/)(page).waitFor();
    },
    shows: named(/^Delete .* permanently\?$/),
    dialog: { modal: true, opener: rowActions },
  },
  {
    name: "reject",
    on: "admin-queue-item",
    open: async (page) => {
      await rejectButton(page).click();
      await named(/^Reject .*\?$/)(page).waitFor();
    },
    shows: named(/^Reject .*\?$/),
    dialog: { modal: true, opener: rejectButton },
  },
  {
    name: "review-shortcuts",
    on: "admin-queue-item",
    open: async (page) => {
      await button("Keyboard shortcuts")(page).click();
      await named("Keyboard shortcuts")(page).waitFor();
    },
    shows: named("Keyboard shortcuts"),
    dialog: { modal: false, opener: button("Keyboard shortcuts") },
  },
  // The next three are audited in light by space.spec.ts and slides.spec.ts.
  {
    name: "shortcuts-and-menu",
    on: "space-board",
    // A phone board is view-only: no keys and no canvas menu.
    width: 1440,
    themes: ["dark"],
    open: async (page) => {
      await openSpaceSheet(page);
      await page.keyboard.press("Shift+F10");
      await page.getByRole("menu", { name: "Canvas menu" }).waitFor();
    },
    shows: named("Keyboard shortcuts"),
    dialog: { modal: false, opener: firstSlide, open: openSpaceSheet },
  },
  {
    name: "open-slide",
    on: "space-board",
    themes: ["dark"],
    open: async (page) => {
      await firstSlide(page).dblclick();
      await button("All slides")(page).waitFor();
    },
    shows: (page) => page.locator("#content").filter({ has: button("All slides")(page) }),
  },
  {
    name: "present",
    on: "space-board",
    themes: ["dark"],
    open: async (page) => {
      await page.getByRole("button", { name: "Present", exact: true }).click();
      // The slide is drawn after the dialog has measured itself.
      await named("Present")(page).locator("[data-slide-face]").waitFor();
    },
    shows: named("Present"),
    dialog: { modal: true, opener: (page) => page.getByRole("button", { name: "Present", exact: true }) },
  },
  {
    // The account menu's help, on the screen with the longest list.
    name: "help",
    on: "space-board",
    width: 1440,
    open: async (page) => {
      await sidebarAccount(page).click();
      await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
      await named("Keyboard shortcuts")(page).waitFor();
    },
    shows: named("Keyboard shortcuts"),
    dialog: { modal: true, opener: sidebarAccount },
  },
  {
    name: "library-personal",
    on: "library",
    open: async (page) => {
      await page.goto("/library?tab=personal");
      await page.getByText("My field notes (sample)").first().waitFor();
    },
    shows: (page) => page.locator("#content").filter({ hasText: "Private until an admin approves it." }),
  },
  {
    name: "error",
    on: "admin-home",
    open: async (page) => {
      await page.route("**/api/harness/**", (route) => route.abort());
      await page.reload();
      // The query client retries three times before it gives up, about seven seconds.
      await page.getByRole("alert").filter({ hasText: "Couldn't load this" }).waitFor();
    },
    shows: (page) => page.getByRole("alert").filter({ hasText: "Couldn't load this" }),
  },
];

/** The state names of the checks that are not a state row, so the ratchet's keys are built in one place. */
export const walkState = "walk";
export const keysState = (name: string) => `${name}-keys`;
export const schools = ["inst-sample", "inst-north"] as const;
export const schoolState = (school: (typeof schools)[number]) => `school-${school}`;

/** Route patterns that have a page.tsx and are not audited, with why. */
export const exempt: Record<string, string> = {
  "/": "redirects by role",
  "/kit": "dev only, 404 in production",
  "/admin/activity": "redirects to /admin",
};

export const accountOf: Record<Role, Account> = { faculty: "faculty", institution_admin: "admin", super_admin: "superadmin" };
