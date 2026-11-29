import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "bakeoff/**"]),
  {
    // Plan §3.2: sizes come from the tokens in globals.css (text-12, text-13, text-xl ...), never text-[Npx].
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "Literal[value=/text-\\[[0-9.]+(px|rem)\\]/]", message: "Use a text size token (text-12, text-13, text-sm ...) instead of an arbitrary text-[Npx] size." },
        { selector: "TemplateElement[value.raw=/text-\\[[0-9.]+(px|rem)\\]/]", message: "Use a text size token (text-12, text-13, text-sm ...) instead of an arbitrary text-[Npx] size." },
      ],
    },
  },
]);

export default eslintConfig;
