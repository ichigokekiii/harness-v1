// Plan §3.2: replace arbitrary text-[Npx] sizes with the matching --text-N token (same px, no visual change).
// Rerunnable: node scripts/codemod-text-sizes.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const allowed = new Set(["9", "10", "11", "12", "13", "14", "15", "16", "18", "22"]);
let files = 0;
let swaps = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx?|jsx?)$/.test(name)) {
      const before = readFileSync(path, "utf8");
      const after = before.replace(/text-\[(\d+)px\]/g, (match, n) => {
        if (!allowed.has(n)) throw new Error(`${path}: ${match} has no token`);
        swaps += 1;
        return `text-${n}`;
      });
      if (after !== before) {
        writeFileSync(path, after);
        files += 1;
      }
    }
  }
}
walk(new URL("../src", import.meta.url).pathname);
console.log(`replaced ${swaps} sizes in ${files} files`);
