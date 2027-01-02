import { expect, type Page, test } from "@playwright/test";
import { open, problems, useRecording } from "./app";

const star = (page: Page, label: string) =>
  page
    .locator("dialog[open] label", { hasText: label })
    .first()
    .evaluate((element) => getComputedStyle(element, "::after").content.includes("*"));

async function addAccount(page: Page) {
  await useRecording(page);
  await open(page, "/accounts");
  await page.getByRole("button", { name: "Add account" }).first().click();
}

async function isOnScreen(page: Page) {
  const box = (await page.locator("dialog .reason").boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

test("required fields have a star, and the main button says under the mouse what is left", async ({ page }) => {
  await addAccount(page);
  expect(await star(page, "Name")).toBe(true);
  expect(await star(page, "Bank, optional")).toBe(false);
  await expect(page.locator("dialog .reason")).toBeHidden();
  const button = page.getByRole("button", { name: "Save account" });
  await button.hover({ force: true }); // it counts as disabled
  await expect(page.locator(".reason li")).toHaveText(["Name"]);
  await expect(page.locator("dialog .reason")).toBeVisible();
  await isOnScreen(page);
  await page.getByLabel("Name").hover();
  await expect(page.locator("dialog .reason")).toBeHidden();
  await page.getByLabel("Name").fill("HDFC savings");
  await button.hover({ force: true });
  await expect(page.locator("dialog .reason")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test("a tap on the main button says what is left, and a tap elsewhere closes it", async ({ page }) => {
    await addAccount(page);
    await page.getByRole("button", { name: "Save account" }).tap({ force: true }); // it counts as disabled
    await expect(page.locator("dialog .reason")).toBeVisible();
    await isOnScreen(page);
    expect(await problems(page)).toEqual([]);
    await expect(page.getByText("Enter the name.")).toBeVisible();
    await page.locator("dialog[open] h2").first().tap();
    await expect(page.locator("dialog .reason")).toBeHidden();
  });
});
