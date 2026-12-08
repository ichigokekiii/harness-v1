import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";
import { openSlide } from "./space-helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test("a citation opens the highlighted page", async ({ page }) => {
  await login(page, "faculty");
  await page.getByRole("link", { name: "Grade 7 ecosystems", exact: true }).click();
  await expect(page).toHaveURL(/thread-ecosystems/);
  await page.getByRole("button", { name: /Source 1/ }).click();
  await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
  await expect(page.getByText("Grade 7 Ecosystems (sample)").first()).toBeVisible();
});

test("on a phone the source sheet takes focus and gives it back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "faculty");
  await page.goto("/chat/thread-ecosystems");
  const cite = page.getByRole("button", { name: /Source 1/ });
  await cite.click();
  await expect(page.getByRole("button", { name: "Close sources" })).toBeFocused();
  await page.keyboard.press("Tab");
  // Tab stays inside the sheet (it wraps among the sheet's own controls).
  await expect(page.getByRole("dialog", { name: "Source" }).locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(cite).toBeFocused();
});

test("a bad upload is rejected, a good one waits for review, and a share stays pending", async ({ page }) => {
  await login(page, "faculty");
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("tab", { name: "Personal" }).click();
  await page.getByLabel("Upload to personal").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await expect(page.getByText("Use a PDF, JPEG, or PNG.")).toBeVisible();
  await expect(page.getByText(/Waiting for review/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Share to institution library" })).toHaveCount(0);
  // A good file is saved to Personal as Pending review. It cannot be shared or cited until the school approves it.
  await page.getByLabel("Upload to personal").setInputFiles({ name: "unit-plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sample") });
  await expect(page.getByRole("status").filter({ hasText: "waiting for your school's review" }).first()).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: "unit-plan" });
  await expect(card).toContainText("Pending");
  await expect(card.getByRole("button", { name: "Share to institution library" })).toHaveCount(0);
});

test("approve updates the queue", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/queue");
  await page.getByRole("link", { name: "Grade 7 worksheet scan (sample)" }).first().click();
  await page.getByRole("button", { name: /^Approve/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Approved Grade 7 worksheet scan (sample)." })).toBeVisible();
  await expect(page).not.toHaveURL(/queue-worksheet/);
});

test("space undo restores a deleted frame", async ({ page }) => {
  await login(page, "faculty");
  await page.goto("/space/board-ecosystems");
  await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
  await openSlide(page, /Show, don't tell/);
  const frame = page.getByRole("button", { name: /^Show, don't tell/ });
  await expect(frame).toHaveCount(1);
  // The open slide is selected. Deleting it leaves nothing to draw, so the grid comes back; Undo restores the tile and does not reopen it.
  await page.keyboard.press("Delete");
  const tiles = page.getByRole("listbox", { name: "Slides" }).getByRole("option");
  await expect(tiles).toHaveCount(9);
  // The toast offers Undo too, so name the one in the history cluster.
  await page.getByRole("group", { name: "History and zoom" }).getByRole("button", { name: "Undo" }).click();
  await expect(tiles).toHaveCount(10);
  await expect(tiles.first()).toHaveAccessibleName(/Show, don't tell/);
  await expect(page.getByRole("button", { name: "All slides" })).toHaveCount(0);
});

test("eval csv has 10 unscored rows", async ({ page }) => {
  await login(page, "admin");
  const text = await page.evaluate(async () => {
    const response = await fetch("/api/harness/eval/export");
    return response.text();
  });
  const rows = text.trim().split("\n");
  expect(rows).toHaveLength(11);
  // Eval tasks start unscored.
  expect(rows.slice(1).every((row) => row.split(",")[3] === "pending")).toBeTruthy();
});

for (const width of [390, 1280]) {
  test(`chat fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await login(page, "faculty");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBeFalsy();
  });
}
