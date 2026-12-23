import { expect, type Page, test } from "@playwright/test";
import { open, useRecording } from "./app";

const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

/** Turns the wheel well past the end of whatever is under the mouse. */
async function wheel(page: Page, down: number) {
  for (let turn = 0; turn < 6; turn++) {
    await page.mouse.wheel(0, down);
    await page.waitForTimeout(60);
  }
}

for (const [size, [width, height]] of Object.entries({ phone: [390, 640], desktop: [1280, 600] })) {
  test.describe(`on a ${size}`, () => {
    test.use({ viewport: { width, height } });

    test("nothing scrolls behind a dialog, also when it is at its end", async ({ page }) => {
      await useRecording(page);
      await open(page, "/accounts");
      await page.evaluate(() => window.scrollTo(0, 60));
      const width = await page.evaluate(() => document.querySelector(".page-body")!.clientWidth);
      await page.getByRole("button", { name: "Add account" }).first().dispatchEvent("click"); // a real click scrolls to the button first
      const dialog = page.locator("dialog[open]");
      await expect(dialog).toBeVisible();
      const before = await scrolled(page);
      expect(before).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.querySelector(".page-body")!.clientWidth), "the page keeps its width").toBe(width);

      await dialog.hover();
      await wheel(page, 700);
      const end = await dialog.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
      expect(Math.abs(end)).toBeLessThan(2);
      expect(await scrolled(page)).toBe(before);
      await wheel(page, -700);
      expect(await scrolled(page)).toBe(before);

      await page.mouse.move(3, 3); // beside the dialog
      await wheel(page, 700);
      expect(await scrolled(page)).toBe(before);

      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      expect(await scrolled(page)).toBe(before);
      await page.mouse.move(width / 2, height / 2);
      await wheel(page, 300);
      expect(await scrolled(page), "the page scrolls again").toBeGreaterThan(before);
    });

    test("a list that opens keeps the scrolling to itself", async ({ page }) => {
      await useRecording(page);
      await open(page, "");
      const button = page.getByLabel("Period").first();
      await button.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(200); // a list closes when the page moves
      await button.click();
      const list = page.getByRole("listbox");
      await list.hover();
      const before = await scrolled(page);
      await wheel(page, 700);
      expect(await scrolled(page)).toBe(before);
      await expect(list).toBeVisible();
    });
  });
}
