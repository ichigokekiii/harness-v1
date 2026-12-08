// Usage: node scripts/diff-shots.mjs <dirA> <dirB>
// Prints changed/same/missing for every PNG name in either folder, and exits 1 if any is missing from one. Uses Playwright's Chromium canvas, no new dependency.
import { chromium } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.error("usage: diff-shots <dirA> <dirB>"); process.exit(1); }
const list = async (dir) => new Set((await readdir(dir)).filter((n) => n.endsWith(".png")));
const [inA, inB] = [await list(a), await list(b)];
const names = [...new Set([...inA, ...inB])].sort();
if (names.length === 0) { console.error("no PNGs in either folder"); process.exit(1); }
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");
for (const name of names) {
  if (!inA.has(name) || !inB.has(name)) {
    console.log(`missing ${name} in ${inA.has(name) ? b : a}`);
    process.exitCode = 1;
    continue;
  }
  const left = await readFile(path.join(a, name));
  const right = await readFile(path.join(b, name));
  const ratio = await page.evaluate(async ([l, r]) => {
    const load = (b64) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `data:image/png;base64,${b64}`; });
    const [x, y] = await Promise.all([load(l), load(r)]);
    if (x.width !== y.width || x.height !== y.height) return 1;
    const px = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
    const p = px(x), q = px(y);
    let n = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 25) n++;
    }
    return n / (p.length / 4);
  }, [left.toString("base64"), right.toString("base64")]);
  console.log(ratio > 0 ? `changed ${name} ${ratio.toFixed(4)}` : `same ${name}`);
}
await browser.close();
