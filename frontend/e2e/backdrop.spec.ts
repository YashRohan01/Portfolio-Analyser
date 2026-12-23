import { expect, type Page, test } from "@playwright/test";
import { open, useRecording } from "./app";

/** What moves by itself, also when nobody touches the screen. Movement that follows the scrolling does not count. */
const moving = (page: Page) =>
  page.evaluate(
    () => document.getAnimations().filter((one) => one.playState === "running" && one.timeline instanceof DocumentTimeline).length,
  );

test("a light follows the mouse over the empty page, and is out over a card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await useRecording(page);
  await open(page, "");
  const light = page.locator(".backdrop-light");
  const middle = () =>
    light.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
    });
  await expect(light).toHaveCSS("opacity", "0");

  const title = (await page.locator(".topbar h1").boundingBox())!;
  const spot = [Math.round(title.x + 20), Math.round(title.y + 10)] as const;
  await page.mouse.move(...spot);
  await expect(light).toHaveCSS("opacity", "0.8");
  await page.mouse.move(spot[0] + 200, spot[1]);
  await expect.poll(middle).toEqual([spot[0] + 200, spot[1]]);

  await page.locator(".page-body .card").first().hover();
  await expect(light).toHaveCSS("opacity", "0");
  await expect.poll(() => moving(page)).toBe(0);
});

test("nothing moves for those who ask for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await useRecording(page);
  await open(page, "");
  expect(await moving(page)).toBe(0);
});

test("the top bar hides what scrolls under it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await useRecording(page);
  await open(page, "");
  await page.evaluate(() => scrollTo(0, 400));
  const cover = () => page.locator(".topbar").evaluate((bar) => Number(getComputedStyle(bar, "::before").opacity));
  await expect.poll(cover).toBe(1);
});
