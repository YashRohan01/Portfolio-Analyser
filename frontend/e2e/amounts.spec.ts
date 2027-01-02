import { expect, type Page, test } from "@playwright/test";
import { open, problems, useRecording } from "./app";

const FUND = {
  asset_type: "MUTUAL_FUND",
  ref: "122639",
  name: "Parag Parikh Flexi Cap Fund - Direct Plan - Growth",
  category: "Flexi Cap Fund",
  issuer: "PPFAS Mutual Fund",
  units: "1542.247",
  value: "508618",
};

/** The user owns one fund, and no stocks. */
async function sell(page: Page) {
  await useRecording(page);
  await page.route("**/api/portfolio/holdings?*state=open*", (route) => {
    const items = route.request().url().includes("MUTUAL_FUND") ? [FUND] : [];
    return route.fulfill({ json: { total: items.length, items, held: items.length, categories: [] } });
  });
  await page.route("**/api/portfolio/mutual-funds/122639", (route) => route.fulfill({ json: FUND }));
  await open(page, "/portfolio");
  const bar = page.locator(".phone-bar");
  if (await bar.isVisible()) {
    await bar.getByRole("button", { name: "Add" }).click();
    await page.getByRole("button", { name: "Add purchase or sale" }).click();
  } else {
    await page.getByRole("button", { name: "Add transaction" }).first().click();
  }
  const dialog = page.locator("dialog[open]").last();
  await dialog.getByRole("button", { name: "Sold" }).click();
  return dialog;
}

for (const [size, [width, height]] of Object.entries({ phone: [390, 844], desktop: [1280, 800] })) {
  test.describe(`on a ${size}`, () => {
    test.use({ viewport: { width, height } });

    test("only what is owned can be sold", async ({ page }) => {
      const dialog = await sell(page);
      await dialog.getByRole("combobox", { name: "Fund" }).click();
      await expect(dialog.getByRole("option")).toHaveCount(1);
      await expect(dialog.getByText("1,542.247 units, worth ₹5,08,618")).toBeVisible();
      expect(await problems(page)).toEqual([]);
      await dialog.getByRole("option").click();
      await expect(dialog.getByText("You own 1,542.247 units, worth ₹5,08,618")).toBeVisible();

      await dialog.getByRole("button", { name: "Stock or ETF" }).click();
      await dialog.getByRole("button", { name: "Sold" }).click();
      await dialog.getByRole("combobox", { name: "Stock or ETF" }).click();
      await expect(dialog.locator(".combobox-list")).toHaveText(/You don't own any stocks or ETFs, so there is nothing to sell/);
      expect(await problems(page)).toEqual([]);
    });

    test("an amount gets its commas while it is typed, behind a rupee sign", async ({ page }) => {
      const dialog = await sell(page);
      const amount = dialog.getByLabel("Amount (₹)");
      await amount.click();
      await page.keyboard.type("350000");
      await expect(amount).toHaveValue("3,50,000");
      for (let step = 0; step < 6; step++) await page.keyboard.press("ArrowLeft"); // behind "3,"
      await page.keyboard.press("Backspace"); // the comma, and with it the 3
      await expect(amount).toHaveValue("50,000");
      await page.keyboard.type("12");
      await expect(amount).toHaveValue("12,50,000");
      expect(await amount.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(2);

      const sign = (await amount.locator("xpath=../span").boundingBox())!;
      const box = (await amount.boundingBox())!;
      const start = await amount.evaluate((input) => parseFloat(getComputedStyle(input).paddingLeft));
      expect(sign.x).toBeGreaterThan(box.x);
      expect(sign.x + sign.width, "the sign ends before the number").toBeLessThan(box.x + start);
      expect(await problems(page)).toEqual([]);
    });
  });
}
