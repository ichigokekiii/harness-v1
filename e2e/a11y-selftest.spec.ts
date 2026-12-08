import { expect, test, type Page } from "@playwright/test";
import { audit, noOverflow } from "./helpers";

// Planted defects, kept on purpose: if audit() stops seeing one of these, the whole sweep is blind to it.

const doc = (body: string, title = "Sample page") =>
  `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>body{margin:0;background:#fff;color:#000}</style></head><body>${body}</body></html>`;

const rules = async (page: Page, html: string) => {
  await page.setContent(html);
  return (await audit(page)).map((finding) => finding.rule);
};

test("a clean page has no finding", async ({ page }) => {
  expect(await rules(page, doc("<main><h1>Sample</h1><button style='width:48px;height:48px'>Go</button></main>"))).toEqual([]);
});

test("pale grey text reports color-contrast", async ({ page }) => {
  expect(await rules(page, doc("<main><h1>Sample</h1><p style='color:#999'>Sample text</p></main>"))).toEqual(["color-contrast"]);
});

test("a positive tabindex reports tabindex, a best-practice rule", async ({ page }) => {
  expect(await rules(page, doc("<main><h1>Sample</h1><button tabindex='2' style='width:48px;height:48px'>Go</button></main>"))).toEqual(["tabindex"]);
});

test("two 16 px buttons side by side report target-size", async ({ page }) => {
  const small = "width:16px;height:16px;padding:0;border:0;font-size:10px";
  await page.setContent(doc(`<main><h1>Sample</h1><button style="${small}">a</button><button style="${small}">b</button></main>`));
  const found = await audit(page);
  expect(found.map((finding) => finding.rule)).toEqual(["target-size"]);
  expect(found[0]?.nodes).toBe(2);
});

test("a clipped 600 px box at 375 reports overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const box = "<div style='overflow:hidden'><div id='wide' style='width:600px;height:20px'></div></div>";
  await page.setContent(doc(`<main><h1>Sample</h1>${box}</main>`));
  expect(await audit(page)).toEqual([{ rule: "overflow-375", nodes: 1, targets: ["div#wide"] }]);
});

test("overflow looks in #content, else main, else body", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const wide = (id: string) => `<div style="overflow:hidden"><div id="${id}" style="width:600px;height:20px"></div></div>`;
  await page.setContent(doc(`<main>${wide("in-main")}<div id="content">${wide("in-content")}</div></main>`));
  expect(await noOverflow(page)).toEqual(["div#in-content"]);
  await page.setContent(doc(`${wide("outside")}<main>${wide("in-main")}</main>`));
  expect(await noOverflow(page)).toEqual(["div#in-main"]);
  await page.setContent(doc(wide("in-body")));
  expect(await noOverflow(page)).toEqual(["div#in-body"]);
  await page.setContent(doc("<div id='content'></div>"));
  expect(await noOverflow(page)).toEqual(["nothing to check"]);
});

test("a wide table that only a screen reader gets is not overflow", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const hidden = "<style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}</style><div class='sr-only'><table style='width:600px'><tr><td>Sample</td></tr></table></div>";
  await page.setContent(doc(`<main><h1>Sample</h1>${hidden}</main>`));
  expect(await noOverflow(page)).toEqual([]);
});

test("no main and two mains report main-count", async ({ page }) => {
  expect(await rules(page, doc("<div><h1>Sample</h1></div>"))).toEqual(["main-count"]);
  expect(await rules(page, doc("<main><h1>Sample</h1></main><main><p>Sample</p></main>"))).toEqual(["main-count"]);
});

test("the layout default title and an empty title report title", async ({ page }) => {
  const body = "<main><h1>Sample</h1></main>";
  expect(await rules(page, doc(body, "It's Tabi"))).toEqual(["title"]);
  // Axe reports a missing title too.
  expect(await rules(page, doc(body, ""))).toEqual(["document-title", "title"]);
});
