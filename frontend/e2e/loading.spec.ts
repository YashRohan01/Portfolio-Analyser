import { expect, type Page, test } from "@playwright/test";
import { open, pages, problems, useRecording } from "./app";

const SIZES = { phone: [390, 844], tablet: [834, 1194], desktop: [1440, 900] } as const;

/** These have nothing to wait for. The last one asks only once a fund is picked. */
const loading = pages.filter((path) => !["/search", "/account", "/analysis?tool=what-if"].includes(path));

/** Keeps the page waiting for its data until it is let go. */
async function hold(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(/\/api\/(?!auth|users\/me)/, async (route) => {
    await held;
    await route.fallback();
  });
  return () => letGo();
}

/** The cards from top to bottom, by their headings. */
const look = (page: Page) =>
  page.evaluate(() => {
    const body = document.querySelector(".page-body")!;
    const cards = [...body.querySelectorAll<HTMLElement>(".card, .stats > div, .account-card, .account-pick")];
    const places = cards.map((card) => card.getBoundingClientRect()).filter((box) => box.height > 0);
    return {
      // Without a name that is only known afterwards, as in "Spent from HDFC Salary"
      titles: [...body.querySelectorAll(".title")].map((title) =>
        [...title.childNodes]
          .filter((node) => !(node instanceof HTMLElement))
          .map((node) => node.textContent)
          .join(""),
      ),
      cards: places.length,
      height: Math.round(body.getBoundingClientRect().height),
    };
  });

for (const [size, [width, height]] of Object.entries(SIZES)) {
  test.describe(`loading on a ${size}`, () => {
    test.use({ viewport: { width, height }, hasTouch: size !== "desktop" });

    for (const path of loading) {
      test(`${path || "the dashboard"} looks like what comes`, async ({ page }) => {
        await useRecording(page);
        await open(page, path); // how much there is on it is remembered from here on
        await expect(page.locator(".ghost")).toHaveCount(0); // a card is remembered once it is drawn, after its data came
        const letGo = await hold(page);
        await page.reload();
        await expect(page.locator(".ghost").first()).toBeAttached();
        await page.evaluate(() => document.fonts.ready);
        const outline = await look(page);
        expect(await problems(page)).toEqual([]);

        letGo();
        await expect(page.locator(".ghost")).toHaveCount(0);
        await page.waitForLoadState("networkidle");
        const loaded = await look(page);
        expect(outline.titles).toEqual(loaded.titles);
        expect(outline.cards).toBe(loaded.cards);
        expect(Math.abs(outline.height - loaded.height) / loaded.height, "how much longer or shorter the page became").toBeLessThan(0.04);
      });
    }
  });
}

test("the outline is there on the first visit, and can't be used or read out", async ({ page }) => {
  await useRecording(page);
  const letGo = await hold(page);
  await page.goto("/demo/accounts");
  const outline = page.locator(".page-body .ghost");
  await expect(outline).toHaveAttribute("aria-hidden", "true");
  await expect(outline).toHaveAttribute("inert", "");
  await expect(page.getByRole("status").filter({ hasText: "Loading your accounts…" })).toHaveCount(1);
  expect(await outline.locator(".bones i").count()).toBeGreaterThan(20);
  letGo();
  await expect(page.getByRole("link", { name: "View spending from HDFC Salary" })).toBeVisible();
  await expect(outline).toHaveCount(0);
});
