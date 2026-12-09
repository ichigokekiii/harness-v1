import { expect, test, type Page } from "@playwright/test";
import { audit, dialogKeys, focusWalk, noOverflow, nontextContrast } from "./helpers";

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

// WCAG 2.5.8's equivalent exception: two 16 px buttons that name a right-click menu doing the same on bigger targets.
const equivalent = async (page: Page, items: { name: string; height: number }[], surface = true) => {
  const small = "width:16px;height:16px;padding:0;border:0;font-size:10px";
  const buttons = ["Rectangle", "Ellipse"].map((name) => `<button style="${small}" aria-label="${name} list" data-equivalent="Sample menu: ${name}">a</button>`).join("");
  const rows = items.map((item) => `<button role="menuitem" data-label="${item.name}" style="display:block;width:120px;height:${item.height}px;padding:0">${item.name}</button>`).join("");
  const open = surface ? `<div data-menu-surface="Sample menu" style="width:200px;height:100px" oncontextmenu="event.preventDefault();const m=document.getElementById('m');m.hidden=false;m.querySelector('button').focus()"></div>` : "";
  const menu = `<div id="m" role="menu" aria-label="Sample menu" hidden onkeydown="if(event.key==='Escape')this.hidden=true">${rows}</div>`;
  await page.setContent(doc(`<main><h1>Sample</h1><div style="display:flex">${buttons}</div>${open}${menu}</main>`));
  const found = await audit(page);
  // The audit closes what it opened.
  await expect(page.getByRole("menu")).toHaveCount(0);
  return found.map((finding) => `${finding.rule} ${finding.targets.join(" | ")}`);
};
const both = [{ name: "Rectangle", height: 28 }, { name: "Ellipse", height: 28 }];

test("a small target whose right-click equivalent is there is not flagged", async ({ page }) => {
  expect(await equivalent(page, both)).toEqual([]);
});

test("a small target whose equivalent menu lacks its item is still flagged", async ({ page }) => {
  expect(await equivalent(page, both.slice(0, 1))).toEqual(['target-size button[aria-label="Ellipse list"]']);
});

test("an equivalent item under 24 px does not count", async ({ page }) => {
  expect(await equivalent(page, [both[0]!, { name: "Ellipse", height: 20 }])).toEqual(['target-size button[aria-label="Ellipse list"]']);
});

test("a named equivalent with no surface to open it does not count", async ({ page }) => {
  expect(await equivalent(page, both, false)).toEqual(['target-size button[aria-label="Rectangle list"] | button[aria-label="Ellipse list"]']);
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

test("a canvas that pans is not overflow, a box clipped beside it is", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const canvas = (extra: string) => `<main><h1>Sample</h1><section style="position:relative;overflow:hidden;height:200px">
    <div data-camera style="transform:translate(200px,0)"><div style="width:600px;height:20px"></div></div>${extra}</section></main>`;
  await page.setContent(doc(canvas("")));
  expect(await noOverflow(page)).toEqual([]);
  await page.setContent(doc(canvas("<div id='bar' style='width:600px;height:20px'></div>")));
  expect(await noOverflow(page)).toEqual(["div#bar"]);
});

test("what a slide draws past itself is not overflow while the slide fits, and is when it does not", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const slide = (width: number) => `<main><div style="overflow:hidden"><div id="face" data-slide-face style="width:${width}px;height:100px"><div style="width:${width + 2}px;height:20px"></div></div></div></main>`;
  await page.setContent(doc(slide(375)));
  expect(await noOverflow(page)).toEqual([]);
  await page.setContent(doc(slide(600)));
  expect(await noOverflow(page)).toEqual(["div#face"]);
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

// The keyboard and non-text checks. A strong ring by default, so each plant below is the only defect on its page.
const keyed = (body: string) => doc(`<style>:focus-visible{outline:2px solid #000;outline-offset:2px}button,input,select{margin:12px;height:40px}</style><main><h1>Sample</h1>${body}</main>`);
const walk = async (page: Page, body: string) => {
  await page.setContent(keyed(body));
  const found = await focusWalk(page, 20);
  const names = (list: typeof found.light) => list.map((finding) => `${finding.rule} ${finding.nodes}`);
  return { light: names(found.light), dark: names(found.dark), walked: found.walked, complete: found.complete };
};

test("a page with visible, uncovered tab stops has no walk finding", async ({ page }) => {
  const file = "<style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}label:focus-within{box-shadow:0 0 0 2px #000}</style><label style='display:inline-block;padding:8px'>Upload<input class='sr-only' type='file'></label>";
  // A date input takes several Tabs of its own (day, month, year, picker), which is not a trap.
  expect(await walk(page, `<button>One</button><input aria-label='Two' style='border:1px solid #555'>${file}<input type='date' aria-label='Day'><button>Last</button>`)).toEqual({ light: [], dark: [], walked: 5, complete: true });
});

test("a button with its outline removed reports focus-visible", async ({ page }) => {
  expect((await walk(page, "<button>One</button><button style='outline:none'>Two</button>")).light).toEqual(["focus-visible 1"]);
});

test("a ring that was there before focus is not a focus indicator", async ({ page }) => {
  expect((await walk(page, "<button style='outline:none;box-shadow:0 0 0 1px #000'>One</button>")).light).toEqual(["focus-visible 1"]);
});

test("a button under a fixed bar reports focus-obscured", async ({ page }) => {
  expect((await walk(page, "<button>One</button><div style='position:fixed;left:0;right:0;bottom:0;height:80px;background:#000'></div><button style='position:fixed;left:20px;bottom:10px'>Two</button><div style='position:fixed;left:0;right:0;bottom:0;height:80px;background:#000'></div>")).light).toEqual(["focus-obscured 1"]);
});

test("a control that swallows Tab reports focus-trap", async ({ page }) => {
  expect((await walk(page, "<button onkeydown='if(event.key===\"Tab\")event.preventDefault()'>One</button><button>Two</button>")).light).toEqual(["focus-trap 1"]);
});

test("Tab sent back to an earlier control reports focus-trap", async ({ page }) => {
  const back = "if(event.key===\"Tab\"){event.preventDefault();document.getElementById(\"b\").focus()}";
  expect((await walk(page, `<button>One</button><button id='b'>Two</button><button onkeydown='${back}'>Three</button><button>Four</button>`)).light).toEqual(["focus-trap 1"]);
});

test("a pale focus ring reports nontext-contrast in each theme it is pale in", async ({ page }) => {
  const theme = "<script>document.documentElement.classList.add('light')</script><style>.dark body{background:#000;color:#fff}.pale:focus-visible{outline-color:#ddd}.night:focus-visible{outline-color:#222}</style>";
  const pale = await walk(page, `${theme}<button class='pale'>One</button><button class='night' style='background:none'>Two</button>`);
  expect(pale.light).toEqual(["nontext-contrast 1"]);
  expect(pale.dark).toEqual(["nontext-contrast 1"]);
  // #ddd shows on black and not on white. #222 shows on white and not on black.
  const found = await focusWalk(page, 20);
  expect([found.light, found.dark].map((list) => list[0]?.targets.map((target) => target.split(" ")[0]))).toEqual([["button[One]"], ["button[Two]"]]);
});

const contrast = async (page: Page, body: string) => {
  await page.setContent(keyed(body));
  return (await nontextContrast(page.locator("body"))).flatMap((finding) => finding.targets.map((target) => `${finding.rule} ${target.replace(/ [\d.]+:1$/, "")}`));
};

test("a strong input border and focus cue pass nontext-contrast", async ({ page }) => {
  const body = "<style>.own:focus{outline:none;border-color:#000!important}</style><input aria-label='Ring' style='border:1px solid #666'><input class='own' aria-label='Border' style='border:1px solid #777'><select aria-label='Pick' style='border:1px solid #666'><option>One</option></select><button>Go</button>";
  await page.setContent(keyed(body));
  // A mouse click first, as the state sweep does before it measures.
  await page.getByRole("button", { name: "Go" }).click();
  expect(await nontextContrast(page.locator("body"))).toEqual([]);
});

test("a pale input border reports nontext-contrast", async ({ page }) => {
  expect(await contrast(page, "<input aria-label='Sample' style='border:1px solid #ddd'>")).toEqual(["nontext-contrast input[Sample] border"]);
});

test("a pale focus cue reports nontext-contrast", async ({ page }) => {
  const body = "<style>input:focus{outline:none;border-color:#aaa!important}</style><input aria-label='Sample' style='border:1px solid #666'><textarea aria-label='Bare' style='outline:none;border:0'></textarea>";
  await page.setContent(keyed(body));
  // #aaa on white is 2.32:1. No change at all is 1:1.
  expect((await nontextContrast(page.locator("body")))[0]?.targets).toEqual(["input[Sample] focus 2.32:1", "textarea[Bare] focus 1.00:1"]);
});

test("a borderless input inside a wrapper that shows a strong ring passes", async ({ page }) => {
  const body = "<style>div:focus-within{box-shadow:0 0 0 2px #000}</style><div><textarea aria-label='Sample' style='outline:none;border:0'></textarea></div>";
  expect(await contrast(page, body)).toEqual([]);
});

// A dialog and the button that opens it. `trap`, `esc` and `back` turn each behaviour off.
const popup = async (page: Page, has: { trap: boolean; esc: boolean; back: boolean }) => {
  await page.setContent(
    keyed(`<button id="open">Open</button><button>Behind</button><div id="box" role="dialog" aria-label="Sample" hidden><button id="a">First</button><button id="b">Last</button></div>
<script>
const get = (id) => document.getElementById(id);
get("open").onclick = () => { get("box").hidden = false; get("a").focus(); };
get("box").onkeydown = (event) => {
  if (${has.trap} && event.key === "Tab") { event.preventDefault(); (document.activeElement === get("a") ? get("b") : get("a")).focus(); }
  if (${has.esc} && event.key === "Escape") { get("box").hidden = true; if (${has.back}) get("open").focus(); }
};
</script>`),
  );
  const opener = page.getByRole("button", { name: "Open" });
  await opener.click();
  const found = await dialogKeys(page, { dialog: page.getByRole("dialog", { name: "Sample" }), opener, modal: true });
  return found.map((finding) => `${finding.rule} ${finding.nodes}`);
};

test("a dialog that traps Tab, closes on Esc and returns focus passes", async ({ page }) => {
  expect(await popup(page, { trap: true, esc: true, back: true })).toEqual([]);
});

test("a dialog that Tab walks out of reports focus-trap", async ({ page }) => {
  expect(await popup(page, { trap: false, esc: true, back: true })).toEqual(["focus-trap 1"]);
});

test("a dialog that Esc does not close reports focus-trap", async ({ page }) => {
  expect(await popup(page, { trap: true, esc: false, back: true })).toEqual(["focus-trap 1"]);
});

test("a dialog that drops focus on close reports focus-return", async ({ page }) => {
  expect(await popup(page, { trap: true, esc: true, back: false })).toEqual(["focus-return 1"]);
});

test("a native modal dialog passes", async ({ page }) => {
  await page.setContent(keyed("<button id='open' onclick='document.querySelector(\"dialog\").showModal()'>Open</button><dialog aria-label='Sample'><button>First</button><button>Last</button></dialog>"));
  const opener = page.getByRole("button", { name: "Open" });
  await opener.click();
  expect(await dialogKeys(page, { dialog: page.getByRole("dialog", { name: "Sample" }), opener, modal: true })).toEqual([]);
});
