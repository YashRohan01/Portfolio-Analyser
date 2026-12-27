import { expect, type Page, test } from "@playwright/test";
import { open, problems, useRecording } from "./app";

const SIP = "/sips/hf6cWKCeTquLU6cx_1rSGA";

async function editSip(page: Page) {
  await useRecording(page);
  await open(page, SIP);
  await page.getByRole("button", { name: "Edit" }).first().click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByText("Delete this SIP").click();
  return dialog;
}

for (const [size, [width, height]] of Object.entries({ phone: [390, 664], desktop: [1280, 640] })) {
  test.describe(`on a ${size}`, () => {
    test.use({ viewport: { width, height } });

    test("the close button stays at the top of a long form, above what scrolls", async ({ page }) => {
      const dialog = await editSip(page);
      const close = dialog.getByRole("button", { name: "Close", exact: true });
      const frame = (await dialog.boundingBox())!;
      for (const down of [0, 200, 10_000]) {
        await dialog.evaluate((element, top) => element.scrollTo(0, top), down);
        const box = (await close.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(frame.y);
        expect(box.y + box.height).toBeLessThan(frame.y + 90);
      }
      expect(await dialog.evaluate((element) => element.scrollTop), "it is long enough to scroll").toBeGreaterThan(0);
      expect(await problems(page)).toEqual([]);
      await close.click(); // fails when something lies over it
      await expect(dialog).toHaveCount(0);
    });

    test("a refused delete leads to the sale in the way", async ({ page }) => {
      const dialog = await editSip(page);
      await page.route(`**/api${SIP}?**`, (route) =>
        route.fulfill({
          status: 409,
          json: { detail: "This would leave the sale on 14 Nov 2025 short.", in_the_way: { id: "t7", kind: "funds", on: "2025-11-14" } },
        }),
      );
      await dialog.getByRole("button", { name: "Hold to delete SIP" }).click({ delay: 1100 });
      await dialog.getByRole("link", { name: "Show that sale" }).click();
      await expect(page).toHaveURL(/\/transactions\?kind=funds&on=2025-11-14&show=t7$/);
      await expect(dialog).toHaveCount(0);
    });
  });
}
