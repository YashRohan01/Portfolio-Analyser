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

test.describe("past the end of a page", () => {
  test.use({ viewport: { width: 1280, height: 600 } });

  /** How far the page and the menu were moved at most, while the wheel is turned and until all is still again. */
  async function pull(page: Page, down: number) {
    await page.evaluate(() => {
      const top = (what: string) => document.querySelector(what)!.getBoundingClientRect().top;
      const start = { page: top(".page"), menu: top(".side") };
      const most = { page: 0, menu: 0, height: 0 };
      const height = document.documentElement.scrollHeight;
      Object.assign(window, { most });
      const look = () => {
        if (Math.abs(top(".page") - start.page) > Math.abs(most.page)) most.page = top(".page") - start.page;
        most.menu = Math.max(most.menu, Math.abs(top(".side") - start.menu));
        most.height = Math.max(most.height, document.documentElement.scrollHeight - height);
        requestAnimationFrame(look);
      };
      look();
    });
    await wheel(page, down);
    await expect.poll(() => page.locator(".page").evaluate((element) => element.style.translate)).toBe("");
    return page.evaluate(() => (window as unknown as { most: { page: number; menu: number; height: number } }).most);
  }

  test("the page gives like a spring at both ends, and the menu stays", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "Safari has its own spring, which can't be seen from inside a page");
    await useRecording(page);
    await open(page, "/spending");
    await page.mouse.move(800, 300);
    const above = await pull(page, -300);
    expect(above.page).toBeGreaterThan(20);
    expect(above.page).toBeLessThan(90);
    expect(above).toMatchObject({ menu: 0, height: 0 });

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const below = await pull(page, 300);
    expect(below.page).toBeLessThan(-20);
    expect(below).toMatchObject({ menu: 0, height: 0 });
  });

  test("turning the wheel over the menu scrolls the page, and springs nothing", async ({ page }) => {
    await useRecording(page);
    await open(page, "/spending");
    await page.mouse.move(100, 300);
    expect(await pull(page, -300)).toEqual({ page: 0, menu: 0, height: 0 });
    await wheel(page, 100);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
  });

  test("nothing springs for somebody who wants less motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await useRecording(page);
    await open(page, "/spending");
    await page.mouse.move(800, 300);
    expect(await pull(page, -300)).toEqual({ page: 0, menu: 0, height: 0 });
  });
});
