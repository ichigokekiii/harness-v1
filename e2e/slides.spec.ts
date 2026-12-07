import { test } from "@playwright/test";
import { reset } from "./helpers";

test.beforeEach(async ({ page }) => {
  await reset(page);
});

// Later Phase 4b tasks fill these.
test.describe("Data fields", () => {});
test.describe("Templates", () => {});
test.describe("Thumbnails", () => {});
test.describe("Slides grid", () => {});
test.describe("Grid keyboard", () => {});
test.describe("Reorder", () => {});
test.describe("Present", () => {});
test.describe("Frame presets", () => {});
test.describe("Space home", () => {});
test.describe("Library citation", () => {});
test.describe("Agent log steps", () => {});
