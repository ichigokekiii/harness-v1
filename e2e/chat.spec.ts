import { expect, test } from "@playwright/test";
import { login, reset } from "./helpers";

test.describe("chat", () => {
  test.beforeEach(async ({ page }) => {
    await reset(page);
  });

  test.describe("Markdown", () => {
    test("a seeded answer with a table renders as a table", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const table = page.getByRole("table");
      await expect(table).toBeVisible();
      await expect(table.getByRole("row")).toHaveCount(3);
      await expect(table.getByRole("columnheader")).toHaveText(["Role", "Example"]);
      // The citation look is unchanged: highlighted sentences, numbered marker buttons, no marker text left over.
      await expect(page.locator("mark")).toHaveCount(2);
      await expect(page.getByRole("button", { name: /^Source \d, / })).toHaveCount(2);
      await expect(page.locator("article").filter({ hasText: "Grade 7 Ecosystems (sample) says" }).first()).not.toContainText("⟦");
    });

    test("an out of range marker renders as plain text", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-markdown-test");
      await expect(page.getByText("⟦9⟧")).toBeVisible();
      await expect(page.getByRole("button", { name: /Source 9/ })).toHaveCount(0);
    });

    test("hostile markdown stays inert", async ({ page }) => {
      await login(page, "faculty");
      const requested: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("x.test")) requested.push(request.url());
      });
      await page.goto("/chat/thread-markdown-test");
      const answer = page.locator("article").filter({ hasText: "Here is the answer." });
      await expect(answer).toBeVisible();
      await page.getByText("click", { exact: true }).click();
      expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
      await expect(answer.locator("img, script")).toHaveCount(0);
      await expect(answer).toContainText("<script>window.__x=1</script>");
      await expect(answer.locator("a[href^='javascript']")).toHaveCount(0);
      // Image syntax is dropped, so no remote fetch can start from answer text.
      await expect(answer).toContainText("This marker has no source.");
      expect(requested).toEqual([]);
    });
  });
});
