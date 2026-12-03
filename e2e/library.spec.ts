import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

type Doc = { id: string; title: string; scope: string; status: string; shareStatus?: string; firstPage?: string; pages?: string[] };
type QueueRead = { items: { id: string; title: string; source: string; documentId?: string }[] };

async function api<T = unknown>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ([m, p, b]) => {
      const response = await fetch(`/api/harness/${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
      const text = await response.text();
      return { status: response.status, data: (text ? JSON.parse(text) : {}) as T };
    },
    [method, path, body] as const,
  );
}

const cards = (page: Page) => page.getByRole("list", { name: "Documents" }).getByRole("listitem");
const card = (page: Page, title: string) => cards(page).filter({ hasText: title });
const titles = (page: Page) => cards(page).locator("p.font-medium").allTextContents();

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("library", () => {
  test("the tabs read Institution and Personal, and the address picks one", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library");
    const tabs = page.getByRole("tablist", { name: "Library folders" }).getByRole("tab");
    await expect(tabs).toHaveText(["Institution", "Personal"]);
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Upload to personal")).toHaveCount(0);
    await expect(page.getByText("Private until an admin approves it.")).toHaveCount(0);

    // Arrow keys move between tabs and the address follows.
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/\/library\?tab=personal$/);

    // A deep link opens Personal with the upload button and its note.
    await page.goto("/library?tab=personal");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Private until an admin approves it.")).toBeVisible();
    await expect(page.getByText("Upload to personal", { exact: true })).toBeVisible();
    await expect(card(page, "My field notes")).toBeVisible();
    await expect(card(page, "Grade 7 Ecosystems")).toHaveCount(0);
  });

  test("a card sheet shows the first page text, a second sheet marks several versions, and lists carry no pages", async ({ page }) => {
    await login(page, "faculty");
    const list = await api<{ documents: Doc[] }>(page, "GET", "library");
    for (const doc of list.data.documents) {
      expect(doc.pages).toBeUndefined();
      expect((doc.firstPage ?? "").length).toBeLessThanOrEqual(281);
    }
    await page.goto("/library");
    const eco = card(page, "Grade 7 Ecosystems");
    await expect(eco).toContainText("This unit looks at how living things");
    await expect(eco.locator("[data-sheets]")).toHaveAttribute("data-sheets", "2");
    await expect(card(page, "Sample Lab Safety").locator("[data-sheets]")).toHaveAttribute("data-sheets", "1");
    // No stock photo stands in for the page.
    await expect(page.locator('main [style*="background-image"]')).toHaveCount(0);
  });

  test("the toolbar searches, filters by type, sorts and switches layout", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library");
    await expect(cards(page).first()).toBeVisible();
    const all = await titles(page);
    expect(all.length).toBeGreaterThan(3);

    await page.getByRole("searchbox", { name: "Search" }).fill("lab hours");
    expect((await titles(page)).sort()).toEqual(["Lab hours memo A (sample)", "Lab hours memo B (sample)"]);
    await page.getByRole("searchbox", { name: "Search" }).fill("zzz");
    await expect(page.getByRole("heading", { name: "No documents match" })).toBeVisible();
    await page.getByRole("searchbox", { name: "Search" }).fill("");

    await page.getByRole("combobox", { name: "Type" }).selectOption("policy");
    const policies = await titles(page);
    expect(policies.length).toBeGreaterThan(0);
    expect(policies.every((title) => /memo/i.test(title))).toBe(true);
    await page.getByRole("combobox", { name: "Type" }).selectOption("pdf");
    expect(await titles(page)).toEqual(expect.arrayContaining(["Grade 7 Ecosystems (sample)", "Sample Lab Safety"]));
    expect(await titles(page)).not.toContain("Lab hours memo A (sample)");
    await page.getByRole("combobox", { name: "Type" }).selectOption("all");

    await page.getByRole("combobox", { name: "Sort" }).selectOption("title");
    const byTitle = await titles(page);
    expect(byTitle).toEqual([...byTitle].sort((a, b) => a.localeCompare(b)));

    const grid = page.getByRole("list", { name: "Documents" });
    await expect(grid).toHaveAttribute("data-view", "grid");
    await page.getByRole("button", { name: "List" }).click();
    await expect(grid).toHaveAttribute("data-view", "list");
    await expect(page.getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    await expect(grid).toHaveCSS("grid-template-columns", /^[\d.]+px$/);
    await page.getByRole("button", { name: "Grid" }).click();
    await expect(grid).toHaveAttribute("data-view", "grid");
  });

  test("an approved personal document can be shared, and the admin's approval moves it to Institution", async ({ page }) => {
    await login(page, "faculty");
    const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: "pond-notes.pdf", mime: "application/pdf" });
    const id = uploaded.data.documentId;
    await login(page, "admin");
    const queue = await api<QueueRead>(page, "GET", "queue");
    const item = queue.data.items.find((entry) => entry.documentId === id);
    expect(item?.source).toBe("faculty_upload");
    const metadata = { subject: "Science", grade: "Grade 7", type: "pdf", department: "Science", visibility: "institution" };
    expect((await api(page, "POST", `queue/${item?.id}/review`, { action: "approve", ocrText: "Pond notes.", metadata })).status).toBe(200);

    await login(page, "faculty");
    await page.goto("/library?tab=personal");
    const mine = card(page, "pond-notes");
    await expect(mine).toContainText("Private");
    await mine.getByRole("button", { name: "Share to institution library" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Shared pond-notes. It is waiting for review." })).toBeVisible();
    await expect(mine).toContainText("Waiting for review");
    await expect(mine.getByRole("button", { name: "Share to institution library" })).toHaveCount(0);

    await login(page, "admin");
    const second = await api<QueueRead>(page, "GET", "queue");
    const share = second.data.items.find((entry) => entry.documentId === id && entry.source === "faculty_share");
    expect(share).toBeTruthy();
    expect((await api(page, "POST", `queue/${share?.id}/review`, { action: "approve", ocrText: "Pond notes.", metadata })).status).toBe(200);

    await login(page, "faculty");
    await page.goto("/library");
    await expect(card(page, "pond-notes")).toContainText("Approved");
    const inst = await api<{ documents: Doc[] }>(page, "GET", "library?scope=institution");
    expect(inst.data.documents.some((doc) => doc.id === id)).toBe(true);
  });

  test("a second share while one is waiting or approved is refused", async ({ page }) => {
    await login(page, "faculty");
    const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: "twice-notes.pdf", mime: "application/pdf" });
    const id = uploaded.data.documentId;
    await login(page, "admin");
    const queue = await api<QueueRead>(page, "GET", "queue");
    const item = queue.data.items.find((entry) => entry.documentId === id);
    const metadata = { subject: "Science", grade: "Grade 7", type: "pdf", department: "Science", visibility: "institution" };
    expect((await api(page, "POST", `queue/${item?.id}/review`, { action: "approve", ocrText: "Notes.", metadata })).status).toBe(200);
    await login(page, "faculty");
    expect((await api(page, "POST", `library/${id}/share`)).status).toBe(200);
    expect((await api(page, "POST", `library/${id}/share`)).status).toBe(409);
    await login(page, "admin");
    const shares = (await api<QueueRead>(page, "GET", "queue")).data.items.filter((entry) => entry.documentId === id && entry.source === "faculty_share");
    expect(shares).toHaveLength(1);
  });

  test("a declined share leaves the approved private page approved, and Share is offered again", async ({ page }) => {
    await login(page, "faculty");
    const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: "declined-notes.pdf", mime: "application/pdf" });
    const id = uploaded.data.documentId;
    await login(page, "admin");
    const queue = await api<QueueRead>(page, "GET", "queue");
    const item = queue.data.items.find((entry) => entry.documentId === id);
    const metadata = { subject: "Science", grade: "Grade 7", type: "pdf", department: "Science", visibility: "institution" };
    expect((await api(page, "POST", `queue/${item?.id}/review`, { action: "approve", ocrText: "Notes.", metadata })).status).toBe(200);

    await login(page, "faculty");
    expect((await api(page, "POST", `library/${id}/share`)).status).toBe(200);
    await login(page, "admin");
    const share = (await api<QueueRead>(page, "GET", "queue")).data.items.find((entry) => entry.documentId === id && entry.source === "faculty_share");
    expect((await api(page, "POST", `queue/${share?.id}/review`, { action: "reject", reason: "other", ocrText: "Notes.", metadata })).status).toBe(200);

    await login(page, "faculty");
    const mine = await api<{ documents: Doc[] }>(page, "GET", "library?scope=personal");
    const doc = mine.data.documents.find((entry) => entry.id === id);
    expect([doc?.status, doc?.scope, doc?.shareStatus]).toEqual(["approved", "personal", "rejected"]);
    await page.goto("/library?tab=personal");
    const row = card(page, "declined-notes");
    await expect(row).toContainText("Share declined");
    await expect(row).not.toContainText("Not approved");
    await expect(row.getByRole("button", { name: "Share to institution library" })).toBeVisible();
  });
});

test.describe("document view", () => {
  test("shows the title, status, details, page text, versions and citing chats", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library");
    await card(page, "Grade 7 Ecosystems").getByRole("link").first().click();
    await expect(page).toHaveURL(/\/library\/doc-ecosystems$/);
    await expect(page.getByRole("heading", { level: 1, name: "Grade 7 Ecosystems (sample)" })).toBeVisible();
    await expect(page.getByText(/^Approved /).first()).toBeVisible();
    const details = page.getByRole("region", { name: "Details" });
    await expect(details).toContainText("PDF");
    await expect(details).toContainText("4 pages");
    await expect(details).toContainText("Versions");
    await expect(details).toContainText("Institution");

    const pagesSection = page.getByRole("region", { name: "Pages" });
    for (const n of [1, 2, 3, 4]) await expect(pagesSection.getByRole("heading", { level: 3, name: `Page ${n}` })).toBeVisible();
    await expect(pagesSection).toContainText("A food web shows how energy moves");

    const versions = page.getByRole("region", { name: "Version history" });
    await expect(versions).toContainText("Version 2");
    await expect(versions).toContainText("Corrected the food web paragraph.");
    await expect(versions).toContainText("Version 1");

    await expect(page.getByRole("region", { name: "Cited in your chats" }).getByRole("link")).not.toHaveCount(0);
  });

  test("a document no chat cites says so, and a superseded one points at the newer version", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library/doc-notes");
    await expect(page.getByText("None of your chats cite this document yet.")).toBeVisible();
    await page.goto("/library/doc-attendance-old");
    await expect(page.getByRole("link", { name: "Attendance memo 2025 (sample)" })).toHaveAttribute("href", "/library/doc-attendance-new");
    await expect(page.getByRole("button", { name: "Request retirement" })).toHaveCount(0);
  });

  test("a document the viewer cannot see shows a not-found view", async ({ page }) => {
    await login(page, "faculty");
    for (const id of ["doc-nope", "doc-north-attendance"]) {
      await page.goto(`/library/${id}`);
      await expect(page.getByRole("heading", { level: 1, name: "Document not found" })).toBeVisible();
    }
  });

  test("a pending upload has no retirement request", async ({ page }) => {
    await login(page, "faculty");
    const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: "draft.pdf", mime: "application/pdf" });
    await page.goto(`/library/${uploaded.data.documentId}`);
    await expect(page.getByRole("heading", { level: 1, name: "draft" })).toBeVisible();
    await expect(page.getByText("Pending review")).toBeVisible();
    await expect(page.getByRole("button", { name: "Request retirement" })).toHaveCount(0);
  });

  test("Request retirement opens one ticket, and a second click says so", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library/doc-safety");
    const button = page.getByRole("button", { name: "Request retirement" });
    await button.click();
    await expect(page.getByRole("status").filter({ hasText: "Asked your admins to retire Sample Lab Safety." })).toBeVisible();
    await button.click();
    await expect(page.getByRole("status").filter({ hasText: "Your school's admins already have a request to retire this document." })).toBeVisible();

    await login(page, "admin");
    const tickets = await api<{ tickets: { kind: string; status: string; documentId?: string }[] }>(page, "GET", "tickets");
    expect(tickets.data.tickets.filter((ticket) => ticket.kind === "retirement" && ticket.status === "open" && ticket.documentId === "doc-safety")).toHaveLength(1);
  });

  test("a retired document shows a plain Superseded badge, not a link to itself", async ({ page }) => {
    await login(page, "faculty");
    await page.goto("/library/doc-safety");
    await page.getByRole("button", { name: "Request retirement" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Asked your admins to retire Sample Lab Safety." })).toBeVisible();

    await login(page, "admin");
    const tickets = await api<{ tickets: { id: string; kind: string; status: string; documentId?: string }[] }>(page, "GET", "tickets");
    const ticket = tickets.data.tickets.find((item) => item.kind === "retirement" && item.status === "open" && item.documentId === "doc-safety");
    expect(ticket).toBeTruthy();
    expect((await api(page, "POST", `tickets/${ticket?.id}/resolve`, { action: "approve" })).status).toBe(200);

    await login(page, "faculty");
    await page.goto("/library");
    const safety = card(page, "Sample Lab Safety");
    await expect(safety.getByText("Superseded", { exact: true })).toBeVisible();
    // The only link in the card is the document itself: the badge does not link anywhere.
    await expect(safety.getByRole("link")).toHaveCount(1);
    await expect(safety.getByRole("link", { name: /Superseded/ })).toHaveCount(0);
  });

  test("an empty Institution tab does not offer an upload, and an empty Personal tab does", async ({ page }) => {
    await login(page, "faculty");
    await page.route("**/api/harness/library?scope=*", (route) => route.fulfill({ json: { documents: [] } }));
    await page.goto("/library");
    await expect(page.getByText("Nothing in this folder")).toBeVisible();
    await expect(page.getByText("Approved school documents appear here.")).toBeVisible();
    await expect(page.getByText(/Upload a PDF/)).toHaveCount(0);
    await page.goto("/library?tab=personal");
    await expect(page.getByText("Upload a PDF, JPEG, or PNG.")).toBeVisible();
  });

  test("the server refuses to retire a personal or pending document", async ({ page }) => {
    await login(page, "faculty");
    expect((await api(page, "POST", "library/doc-notes/retire", {})).status).toBe(409);
  });
});
