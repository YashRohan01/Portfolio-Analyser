import { expect, type Page, test } from "@playwright/test";
import { open, useRecording } from "./app";

const place = (page: Page) => page.locator(".backdrop-place").evaluate((element) => getComputedStyle(element).transform);
/** What moves by itself, also when nobody touches the screen. Movement that follows the scrolling does not count. */
const moving = (page: Page) =>
  page.evaluate(
    () => document.getAnimations().filter((one) => one.playState === "running" && one.timeline instanceof DocumentTimeline).length,
  );

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === "webkit", "Desktop Safari has a mouse, whatever its size");

  test("the light glides to another place with the page, and then everything rests", async ({ page }) => {
    await useRecording(page);
    await open(page, "");
    await expect.poll(() => moving(page)).toBe(0);
    const before = await place(page);
    await page.locator(".phone-bar").getByRole("link", { name: "Spending" }).tap();
    await expect.poll(() => place(page)).not.toBe(before);
    await expect.poll(() => moving(page)).toBe(0);
  });
});

test("the light holds still for those who ask for less motion", async ({ page }) => {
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
