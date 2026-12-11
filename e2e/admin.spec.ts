import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

/* Plan §5.2 (Home) and §5.4 (review loop) acceptance. */

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("Nav badges", () => {
  test("badges show waiting pages, pending sign-ups and open tickets", async ({ page }) => {
    await login(page, "admin");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "OCR review 12 waiting" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "People 2 pending" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Tickets 4 open" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Activity" })).toHaveCount(0);
  });

  test("after one approval the badge, Home and the queue all read 11", async ({ page }) => {
    await login(page, "admin");
    const status = await page.evaluate(async () => {
      const item = (await (await fetch("/api/harness/queue/queue-annex")).json()).item;
      const response = await fetch("/api/harness/queue/queue-annex/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve", ocrText: item.ocrText, metadata: item.metadata }),
      });
      return response.status;
    });
    expect(status).toBe(200);
    await page.goto("/admin");
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "OCR review 11 waiting" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Waiting for review/ })).toContainText("11");
    await expect(page.getByText("11 pages waiting now.")).toBeVisible();
    const queue = await page.evaluate(async () => (await (await fetch("/api/harness/queue")).json()).items.length);
    expect(queue).toBe(11);
  });

  test("the old Activity address lands on Home", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/activity");
    await expect(page).toHaveURL(/\/admin$/);
  });
});

test.describe("Home", () => {
  test("waiting shows 12 and the age table sums to 12", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    const tile = page.getByRole("link", { name: /Waiting for review/ });
    await expect(tile).toContainText("12");
    const table = page.locator("table", { has: page.locator("caption", { hasText: "Pages waiting for review by age" }) });
    const cells = await table.locator("tbody tr").evaluateAll((rows) =>
      rows.map((row) => [...row.querySelectorAll("td")].reduce((sum, cell) => sum + Number.parseInt(cell.textContent ?? "0", 10), 0)),
    );
    expect(cells.reduce((sum, value) => sum + value, 0)).toBe(12);
  });

  test("the range drives the comparison on every KPI", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByText("in the previous 7 days").first()).toBeVisible();
    await page.getByRole("button", { name: "30 days" }).click();
    await expect(page.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("30 days ago")).toBeVisible();
    await expect(page.getByText("in the previous 30 days").first()).toBeVisible();
    await expect(page.getByText("in the previous 7 days")).toHaveCount(0);
  });

  test("every tile link opens a page with its heading", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Review queue by age" })).toBeVisible();
    const hrefs = await page
      .locator("#content a[href^='/admin'], #content a[href^='/eval']")
      .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href") ?? ""))]);
    expect(hrefs.length).toBeGreaterThan(10);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }), href).toBeVisible();
      expect(new URL(page.url()).pathname, href).toBe(new URL(href, page.url()).pathname);
    }
  });

  test("an unanswerable question shows up as a gap", async ({ page }) => {
    await login(page, "faculty");
    await page.getByLabel("Message").fill("Where is the robotics club room?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("No approved page answers this yet.")).toBeVisible();
    await login(page, "admin");
    await page.goto("/admin");
    await expect(page.getByText("Where is the robotics club room?").first()).toBeVisible();
    await expect(page.getByText("91 of 101 answered with a source")).toBeVisible();
  });

  test("Create ticket files one ticket per topic", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin");
    await page.getByRole("button", { name: "Create ticket for PE uniform policy" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Opened a ticket for PE uniform policy." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Upload document for PE uniform policy" })).toBeVisible();
    const again = await page.evaluate(async () => {
      const response = await fetch("/api/harness/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: "PE uniform policy" }) });
      return response.status;
    });
    expect(again).toBe(409);
    const open = await page.evaluate(async () => (await (await fetch("/api/harness/counts")).json()).tickets);
    expect(open).toBe(5);
  });
});

test.describe("OCR review queue", () => {
  const rows = (page: import("@playwright/test").Page) => page.getByRole("table", { name: "Pages waiting for review" }).locator("tbody tr");

  test("lists lowest confidence first and filters by band", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue");
    await expect(rows(page)).toHaveCount(12);
    await expect(rows(page).first()).toContainText("62%");
    await page.getByRole("button", { name: "Needs a person 3" }).click();
    await expect(rows(page)).toHaveCount(3);
    await page.getByRole("button", { name: "Flagged 1" }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Possible injected instructions");
  });

  test("links from Home land filtered", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue?age=d7");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Blurry attendance sheet");
    await page.getByRole("link", { name: /Clear the age filter/ }).click();
    await expect(rows(page)).toHaveCount(12);
    await page.goto("/admin/queue?band=person");
    await expect(rows(page)).toHaveCount(3);
  });

  test("bulk approve asks first, then Undo puts the pages back", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue");
    await expect(page.getByRole("checkbox", { name: "Select Staff memo draft (sample)" })).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: "Select Grade 7 worksheet scan (sample)" })).toBeDisabled();
    await page.getByRole("checkbox", { name: "Select Attendance policy annex (sample)" }).check();
    await page.getByRole("checkbox", { name: "Select Field trip waiver (sample)" }).check();
    await page.getByRole("button", { name: "Approve 2" }).click();
    const dialog = page.getByRole("dialog", { name: "Approve 2 pages?" });
    await expect(dialog).toContainText("Field trip waiver (sample)");
    await dialog.getByRole("button", { name: "Approve 2 pages" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Approved 2 pages." })).toBeVisible();
    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "OCR review 10 waiting" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Moved 2 pages back to the queue." })).toBeVisible();
    await expect(rows(page)).toHaveCount(12);
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "OCR review 12 waiting" })).toBeVisible();
  });

  test("the server refuses to bulk approve flagged or low pages", async ({ page }) => {
    await login(page, "admin");
    const statuses = await page.evaluate(async () => {
      const post = (ids: string[]) =>
        fetch("/api/harness/queue/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) }).then((response) => response.status);
      return [await post(["queue-annex", "queue-memo"]), await post(["queue-worksheet"]), (await (await fetch("/api/harness/counts")).json()).queue];
    });
    expect(statuses).toEqual([409, 409, 12]);
  });

  test("on a phone each card keeps its Review link", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "admin");
    await page.goto("/admin/queue");
    await expect(page.getByRole("link", { name: "Review Grade 7 worksheet scan (sample)" })).toBeVisible();
  });
});

test.describe("Review loop", () => {
  type Item = { id: string; ocrText: string; metadata: Record<string, unknown> };

  /** Leave exactly three unflagged pages waiting: the worksheet (62), the annex (88) and the lab handbook (90). */
  async function leaveThree(page: import("@playwright/test").Page) {
    const statuses = await page.evaluate(async () => {
      const post = (path: string, body: unknown) =>
        fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => response.status);
      const out: number[] = [];
      for (const id of ["queue-memo", "queue-blurry"]) {
        const item = (await (await fetch(`/api/harness/queue/${id}`)).json()).item as Item;
        out.push(await post(`/api/harness/queue/${id}/review`, { action: "reject", reason: "duplicate", ocrText: item.ocrText, metadata: item.metadata }));
      }
      out.push(await post("/api/harness/queue/approve", { ids: ["queue-share", "queue-math", "queue-waiver", "queue-windows", "queue-rules", "queue-seating", "queue-pta"] }));
      return out;
    });
    expect(statuses).toEqual([200, 200, 200]);
  }

  test("three pages reviewed with the keyboard alone, then Undo", async ({ page }) => {
    await login(page, "admin");
    await leaveThree(page);
    await page.goto("/admin/queue/queue-worksheet");
    await expect(page.getByText("1 of 3")).toBeVisible();
    await page.keyboard.press("a");
    await expect(page).toHaveURL(/queue-annex$/);
    // The count is pages still waiting: the worksheet left the queue.
    await expect(page.getByText("1 of 2")).toBeVisible();
    await page.keyboard.press("a");
    await expect(page).toHaveURL(/queue-lab$/);
    await expect(page.getByText("1 of 1")).toBeVisible();
    await page.keyboard.press("r");
    const dialog = page.getByRole("dialog", { name: /^Reject Lab safety handbook/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Reject page" })).toBeDisabled();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/queue$/);
    await expect(page.getByText("Nothing to review")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page).toHaveURL(/queue-lab$/);
    await expect(page.getByRole("button", { name: /^Approve/ })).toBeEnabled();
    expect(await page.evaluate(async () => (await (await fetch("/api/harness/counts")).json()).queue)).toBe(1);
  });

  test("typing in the text does not trigger shortcuts", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-annex");
    await page.getByLabel("Extracted text").click();
    await page.keyboard.type(" a r n j");
    await expect(page).toHaveURL(/queue-annex$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Extracted text")).toHaveValue(/ a r n j$/);
  });

  test("holding A approves one page, not the queue", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-annex");
    await expect(page.getByRole("button", { name: /^Approve/ })).toBeEnabled();
    await page.keyboard.down("a");
    await expect(page).not.toHaveURL(/queue-annex$/);
    await expect(page.getByText("of 11")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Approve/ })).toBeEnabled();
    // Still held: the repeats now land on the next page, which is ready and approvable.
    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.down("a");
      await page.waitForTimeout(300);
    }
    await page.keyboard.up("a");
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(async () => (await (await fetch("/api/harness/counts")).json()).queue)).toBe(11);
  });

  test("a page reviewed twice is refused the second time", async ({ page }) => {
    await login(page, "admin");
    const statuses = await page.evaluate(async () => {
      const item = (await (await fetch("/api/harness/queue/queue-annex")).json()).item;
      const send = () =>
        fetch("/api/harness/queue/queue-annex/review", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "approve", ocrText: item.ocrText, metadata: item.metadata }),
        }).then((response) => response.status);
      return [await send(), await send()];
    });
    expect(statuses).toEqual([200, 409]);
  });

  test("J and K move between pages in review order", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-worksheet");
    await expect(page.getByText("1 of 12")).toBeVisible();
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/queue-memo$/);
    await expect(page.getByText("2 of 12")).toBeVisible();
    await page.keyboard.press("k");
    await expect(page).toHaveURL(/queue-worksheet$/);
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  });
});

test.describe("Documents", () => {
  test("Remove from search confirms, and Undo restores it", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/documents");
    const row = page.getByRole("row", { name: /Sample Lab Safety/ });
    await row.getByRole("button", { name: "More actions for Sample Lab Safety" }).click();
    await page.getByRole("menuitem", { name: "Remove from search" }).click();
    await page.getByRole("dialog", { name: "Remove Sample Lab Safety from search?" }).getByRole("button", { name: "Remove from search" }).click();
    await expect(row).toContainText("Removed from search");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row).toContainText("Approved");
  });

  test("a superseded memo names its replacement, and a Home Review link opens the document", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/documents?doc=doc-attendance-old");
    await expect(page.getByRole("searchbox", { name: "Search documents" })).toHaveValue("Attendance memo 2024 (sample)");
    await expect(page.getByRole("row", { name: /Attendance memo 2024/ })).toContainText("Superseded");
    await expect(page.getByRole("row", { name: /Attendance memo 2024/ })).toContainText("by Attendance memo 2025 (sample)");
  });
});

test.describe("People", () => {
  test("approving a sign-up activates it and the person can sign in", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/people?tab=pending");
    await expect(page.getByRole("table", { name: "Pending people" })).not.toContainText("Unknown");
    await page.getByRole("combobox", { name: "Role for Juan Demo" }).selectOption("faculty");
    await page.getByRole("button", { name: "Approve Juan Demo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Approved Juan Demo as faculty." })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "People 1 pending" })).toBeVisible();
    await page.getByRole("tab", { name: /Active/ }).click();
    await expect(page.getByRole("table", { name: "Active people" })).toContainText("Juan Demo");
    await login(page, "juan");
    await expect(page).toHaveURL(/\/chat$/);
  });

  test("declining a sign-up blocks sign-in with a reason", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/people?tab=pending");
    await page.getByRole("button", { name: "Decline Maria Sample" }).click();
    const dialog = page.getByRole("dialog", { name: "Decline Maria Sample's sign-up?" });
    await dialog.getByLabel("Reason (optional)").fill("Please use your school email.");
    await dialog.getByRole("button", { name: "Decline sign-up" }).click();
    await expect(page.getByRole("table", { name: "Pending people" })).not.toContainText("Maria Sample");
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Username").fill("maria");
    await page.getByLabel("Password").fill("123456");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByText("Your school's admin declined this account.")).toBeVisible();
  });

  test("Disable asks first", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/people");
    await page.getByRole("button", { name: "Disable Mira Sample" }).click();
    await page.getByRole("dialog", { name: "Disable Mira Sample?" }).getByRole("button", { name: "Disable account" }).click();
    await page.getByRole("tab", { name: /Disabled/ }).click();
    await expect(page.getByRole("table", { name: "Disabled people" })).toContainText("Mira Sample");
  });
});

test.describe("Tickets", () => {
  test("retiring keeps the document listed as removed from search", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/tickets?kind=retirement");
    await expect(page.getByRole("table", { name: "Open tickets" }).locator("tbody tr")).toHaveCount(2);
    await page.getByRole("button", { name: "Retire for Retire lab hours memo A" }).click();
    await page.getByRole("dialog", { name: "Retire lab hours memo A?" }).getByRole("button", { name: "Retire document" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Retired lab hours memo A." })).toBeVisible();
    await page.goto("/admin/documents");
    await expect(page.getByRole("row", { name: /Lab hours memo A/ })).toContainText("Removed from search");
    const retired = await page.evaluate(async () => (await (await fetch("/api/harness/audit")).json()).events.filter((event: { action: string }) => event.action === "retire").length);
    expect(retired).toBe(1);
  });

  test("Upload document opens the queue for the ticket's topic", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/tickets");
    await page.getByRole("link", { name: "Upload document for Missing bus schedule" }).click();
    await expect(page).toHaveURL(/\/admin\/queue\?for=ticket-bus/);
    await expect(page.getByRole("note")).toContainText("Uploading for: Bus schedule");
  });
});

test.describe("Audit", () => {
  test("the unanswered filter lists this week's 9 gaps", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/audit?show=unanswered");
    await expect(page.getByRole("combobox", { name: "Date range" })).toHaveValue("7");
    await expect(page.getByRole("table", { name: "Audit events", exact: true }).locator("tbody tr")).toHaveCount(9);
    await expect(page.getByRole("table", { name: "Audit events", exact: true })).not.toContainText("institution_admin");
  });

  test("Export CSV downloads the filtered rows with a header, formula-safe", async ({ page }) => {
    await login(page, "faculty");
    await page.getByLabel("Message").fill("=1+1 when is the science fair?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("No approved page answers this yet.")).toBeVisible();
    await login(page, "admin");
    await page.goto("/admin/audit?action=ask&q=science%20fair");
    await expect(page.getByRole("table", { name: "Audit events", exact: true }).locator("tbody tr")).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
    const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString("utf8"));
    expect(text.startsWith("\uFEFF")).toBe(true);
    const lines = text.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Time,Person,Action,Object");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(",Demo Teacher,Question asked,'=1+1 when is the science fair?");
  });
});

test.describe("Review fixes", () => {
  test("bulk approve ignores a repeated id, and Undo restores the page", async ({ page }) => {
    await login(page, "admin");
    const result = await page.evaluate(async () => {
      const post = (path: string, body: unknown) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => response.status);
      const approve = await post("/api/harness/queue/approve", { ids: ["queue-annex", "queue-annex"] });
      const undo = await post("/api/harness/queue/undo", { ids: ["queue-annex"] });
      const counts = (await (await fetch("/api/harness/counts")).json()).queue;
      const approvals = (await (await fetch("/api/harness/audit")).json()).events.filter((event: { action: string; detail: string }) => event.action === "approve" && event.detail.includes("Attendance policy annex")).length;
      return [approve, undo, counts, approvals];
    });
    expect(result).toEqual([200, 200, 12, 1]);
  });

  test("Undo restores the text as it was before the edit", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-annex");
    const text = page.getByLabel("Extracted text");
    const original = await text.inputValue();
    await text.fill("Edited by the reviewer");
    await page.getByRole("button", { name: /^Approve/ }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page).toHaveURL(/queue-annex$/);
    await expect(page.getByLabel("Extracted text")).toHaveValue(original);
  });

  test("a page decided elsewhere stops offering actions after the 409", async ({ page }) => {
    await login(page, "admin");
    await page.goto("/admin/queue/queue-annex");
    await expect(page.getByRole("button", { name: /^Approve/ })).toBeEnabled();
    await page.evaluate(async () => {
      const item = (await (await fetch("/api/harness/queue/queue-annex")).json()).item;
      await fetch("/api/harness/queue/queue-annex/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve", ocrText: item.ocrText, metadata: item.metadata }) });
    });
    await page.keyboard.press("a");
    await expect(page.getByRole("status").filter({ hasText: "already reviewed" })).toBeVisible();
    await expect(page.getByText("It is no longer in the queue.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  });
});

test("study tasks that cannot load say so, and Try again loads them", async ({ page }) => {
  await login(page, "admin");
  await page.route("**/api/harness/eval", (route) => route.abort());
  await page.goto("/eval");
  // The query client retries three times before it gives up, about seven seconds.
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load this" });
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await page.unroute("**/api/harness/eval");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Find the lab rule from the paper packet.").first()).toBeVisible();
});

test("a Home with no questions says so in one line", async ({ page }) => {
  await login(page, "admin");
  await page.route("**/api/harness/admin/home?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.answered = { ...body.answered, current: { percent: null, hits: 0, total: 0 }, weekly: [], topics: [] };
    await route.fulfill({ response, json: body });
  });
  await page.goto("/admin");
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Questions without an answer" }) }).last();
  await expect(card.getByText("No questions yet")).toBeVisible();
  await expect(card.getByText(/Every question in this period|unanswered, by topic/)).toHaveCount(0);
});
