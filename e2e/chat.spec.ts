import { test } from "@playwright/test";
import { reset } from "./helpers";

test.describe("chat", () => {
  test.beforeEach(async ({ page }) => {
    await reset(page);
  });
});
