import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

/* Paper-parity PRs from docs/plan.md, one describe each, asserting what a user sees or the API returns. */

type Home = {
  answered: { current: { hits: number; total: number }; topics: { topic: string; count: number }[] };
  asked: { label: string; count: number }[];
  opened: { label: string; count: number }[];
};

async function home(page: Page) {
  return page.evaluate(async () => (await fetch("/api/harness/admin/home?days=7")).json()) as Promise<Home>;
}

const countOf = (rows: { label: string; count: number }[], label: string) => rows.find((row) => row.label === label)?.count ?? 0;

test.beforeEach(async ({ page }) => {
  await reset(page);
});

test.describe("PR 5: real activity counts", () => {
  test("asking a question and opening its source each count once", async ({ page }) => {
    await login(page, "admin");
    const before = await home(page);

    await login(page, "faculty");
    await page.getByLabel("Message").fill("What should Grade 7 study about ecosystems?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.waitForURL(/thread-ecosystems/);
    await page.getByRole("button", { name: /Source 1/ }).last().click();
    await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
    await page.waitForLoadState("networkidle");

    await login(page, "admin");
    const after = await home(page);
    expect(countOf(after.asked, "Grade 7 ecosystems")).toBe(countOf(before.asked, "Grade 7 ecosystems") + 1);
    const source = "Grade 7 Ecosystems (sample), p. 2";
    expect(countOf(after.opened, source)).toBe(countOf(before.opened, source) + 1);
    expect(after.answered.current).toEqual({ ...before.answered.current, hits: before.answered.current.hits + 1, total: before.answered.current.total + 1 });
  });

  test("an unanswerable question adds its topic to the gaps", async ({ page }) => {
    await login(page, "faculty");
    await page.getByLabel("Message").fill("When is the science fair?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("No reliable passage")).toBeVisible();

    await login(page, "admin");
    const after = await home(page);
    expect(after.answered.topics.find((row) => row.topic === "When is the science fair?")?.count).toBe(1);
    expect(after.answered.current).toMatchObject({ hits: 91, total: 101 });
  });
});
