import { expect, test } from "@playwright/test";
import { open, pages, problems, useRecording } from "./app";

const TOUCH = [
  [320, 640],
  [344, 882], // Galaxy Z Fold, closed
  [360, 740],
  [393, 852],
  [430, 932],
  [540, 720], // Surface Duo, one screen
  [667, 375],
  [719, 820], // Galaxy Z Fold, open
  [768, 1024],
  [834, 1194],
  [915, 412],
  [1024, 768],
  [1366, 1024],
];
const MOUSE = [
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
];

let missing: string[];
test.beforeEach(async ({ page }) => {
  missing = await useRecording(page);
});
// A page that shows an error instead of its content would fit any screen
test.afterEach(() => expect(missing, "Requests without a recorded answer").toEqual([]));

for (const [kind, sizes, hasTouch] of [
  ["phones and tablets", TOUCH, true],
  ["laptops and desktops", MOUSE, false],
] as const) {
  test.describe(kind, () => {
    test.use({ hasTouch });
    for (const path of pages) {
      test(`${path || "the dashboard"} fits`, async ({ page }) => {
        await open(page, path);
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => problems(page), { message: `${width} by ${height}`, timeout: 3000 }).toEqual([]);
        }
      });
    }
  });
}

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

  test("the bar at the bottom leads around and stays in view", async ({ page }) => {
    await open(page, "");
    const bar = page.locator(".phone-bar");
    await bar.getByRole("link", { name: "Spending" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Spending" })).toBeVisible();
    await page.evaluate(() => scrollTo(0, 1500));
    await expect(bar).toBeInViewport({ ratio: 1 });
  });

  for (const form of ["Add transaction", "Add purchase or sale", "Set up a SIP", "Add recurring payment"]) {
    test(`"${form}" fits`, async ({ page }) => {
      await open(page, "");
      await page.locator(".phone-bar").getByRole("button", { name: "Add" }).tap();
      await page.getByRole("dialog").getByRole("button", { name: form, exact: true }).tap();
      await expect(page.locator("dialog[open] .form-foot").last()).toBeInViewport();
      expect(await problems(page)).toEqual([]);
    });
  }

  test("the menu has every page, and the types of other assets are a list", async ({ page }) => {
    await open(page, "");
    await page.locator(".phone-bar").getByRole("button", { name: "More" }).tap();
    const menu = page.getByRole("dialog");
    await expect(menu.getByRole("link")).toHaveText([
      ...["Dashboard", "Wealth", "Goals", "Spending", "Accounts", "Recurring", "Statements", "Categories"],
      ...["My portfolio", "Mutual funds", "Stocks and ETFs", "Other assets", "Family portfolio", "Holdings analysis"],
      ...["Transactions", "Activity", "Settings"],
    ]);
    await expect(menu.getByRole("button", { name: "Log out" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await menu.getByRole("link", { name: /^My portfolio/ }).tap();
    await expect(menu).toHaveCount(0);
    await page.getByRole("navigation", { name: "My portfolio" }).getByRole("link", { name: "Assets" }).tap();
    await page.getByRole("combobox", { name: "Other assets" }).tap();
    await page.getByRole("option", { name: "Fixed deposits" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Fixed deposits" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });

  test("a row opens to show the rest of it", async ({ page }) => {
    await open(page, "/transactions");
    await page.getByRole("tab", { name: "Funds" }).tap();
    const units = page.locator("tbody tr").first().getByText("42.425");
    await expect(units).toBeHidden();
    await page
      .getByRole("button", { name: /details/ })
      .first()
      .tap();
    await expect(units).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });

  test("the filters of the transactions fold out, and every kind fits", async ({ page }) => {
    await open(page, "/transactions");
    const dates = page.getByRole("combobox", { name: "Dates" });
    await expect(dates).toBeHidden();
    await expect(page.locator("tbody tr").first()).toBeInViewport();
    await page.getByRole("button", { name: "More filters" }).tap();
    await expect(dates).toBeVisible();
    expect(await problems(page)).toEqual([]);
    for (const [tab, kind] of [
      ["Stocks", "Stocks"],
      ["FDs", "Fixed deposits"],
    ]) {
      await page.getByRole("tab", { name: tab }).tap();
      await expect(page.getByRole("heading", { level: 2, name: kind })).toBeVisible();
      expect(await problems(page)).toEqual([]);
    }
  });

  test("the transaction history of a fund and its filters fit", async ({ page }) => {
    await open(page, "/funds/122639");
    await page.getByRole("tab", { name: "History" }).tap();
    await expect(page.getByRole("heading", { level: 2, name: "Transactions" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await page.getByRole("button", { name: "More filters" }).tap();
    await expect(page.getByRole("combobox", { name: "Type" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });

  test("one line with the title and the way back stays at the top, and the choices stay on one line", async ({ page }) => {
    for (const path of ["/funds", "/portfolio", "/funds/122639", "/spending", "/accounts", "/analysis"]) {
      await open(page, path);
      await page.evaluate(() => scrollTo(0, 900));
      const top = await page.locator(".topbar").boundingBox();
      expect([top!.y, top!.height <= 88], path).toEqual([0, true]);
      for (const row of await page.locator(".segments").all()) {
        if (await row.isVisible()) expect((await row.boundingBox())!.height, path).toBeLessThan(60);
      }
    }
    await open(page, "/funds");
    await page.getByRole("button", { name: "About Mutual funds" }).tap();
    await expect(page.getByText("How the funds you hold are doing")).toBeVisible();
    await open(page, "/funds/122639");
    await page.getByRole("link", { name: "Back to Mutual funds" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Mutual funds" })).toBeVisible();
  });

  test("a sheet goes away when it is pulled down, and stays after a short pull", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chromium can pretend to be a moving finger");
    await open(page, "");
    await page.locator(".phone-bar").getByRole("button", { name: "More" }).tap();
    const sheet = page.getByRole("dialog");
    await sheet.evaluate((one) => Promise.all(one.getAnimations().map((each) => each.finished)));
    const devtools = await page.context().newCDPSession(page);
    const pull = async (distance: number) => {
      const { y } = (await sheet.boundingBox())!;
      const finger = (type: string, down?: number) =>
        devtools.send("Input.dispatchTouchEvent", { type, touchPoints: down === undefined ? [] : [{ x: 150, y: y + 30 + down }] } as never);
      await finger("touchStart", 0);
      await finger("touchMove", distance / 2);
      await finger("touchMove", distance);
      await finger("touchEnd");
    };
    await pull(20);
    await expect(sheet).toBeVisible();
    await sheet.evaluate((one) => Promise.all(one.getAnimations().map((each) => each.finished)));
    await pull(200);
    await expect(sheet).toHaveCount(0);
  });

  test("everything to press is large enough for a finger", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chromium pretends to have a coarse pointer");
    await open(page, "/spending");
    const small = await page.locator(".button, .icon-button, .segments :is(button, a), .bar-item, input").evaluateAll((all) =>
      all
        .filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.matches("[type=checkbox], [type=radio]"))
        .filter((one) => one.getBoundingClientRect().height < 44)
        .map((one) => one.outerHTML.slice(0, 80)),
    );
    expect(small).toEqual([]);
  });
});

test("nothing lies under the hinge of a phone with two screens", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium knows about hinges");
  await page.setViewportSize({ width: 1114, height: 720 });
  await open(page, "");
  const devtools = await context.newCDPSession(page);
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1114,
    height: 720,
    deviceScaleFactor: 1,
    mobile: true,
    displayFeature: { orientation: "vertical", offset: 540, maskLength: 34 },
  });
  for (const path of ["", "/spending", "/portfolio", "/assets", "/transactions"]) {
    await open(page, path);
    expect(await page.evaluate(() => matchMedia("(horizontal-viewport-segments: 2)").matches)).toBe(true);
    const hidden = () =>
      page.locator(".page-body .card, .page-body button, .topbar button, .page-tabs a, h1").evaluateAll((all) =>
        all
          .filter((one) => one.checkVisibility({ visibilityProperty: true }))
          .filter((one) => one.getBoundingClientRect().left < 574 && one.getBoundingClientRect().right > 540)
          .map((one) => one.textContent),
      );
    await expect.poll(hidden, { message: path }).toEqual([]);
  }
});

test("the bar to undo stays in view on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "/activity");
  await page
    .getByRole("checkbox", { name: /^Select: / })
    .last()
    .click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole("button", { name: "Undo 1" })).toBeInViewport({ ratio: 1 });
  expect(await problems(page)).toEqual([]);
});

test("the menu opens to the pages of a section, and the tabs mark the page and the type that is open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/assets/kinds/epf");
  const menu = page.getByRole("navigation", { name: "Main" });
  const link = (name: string) => menu.getByRole("link", { name });
  await expect(link("My portfolio")).toHaveAttribute("aria-current", "true");
  await expect(link("My portfolio").locator("svg")).toHaveCount(1); // its own icon, and no tick
  await expect(link("Wealth")).toHaveCount(0);
  const tabs = page.getByRole("navigation", { name: "My portfolio" });
  const types = page.getByRole("navigation", { name: "Other assets" });
  await expect(tabs.getByRole("link", { name: "Other assets" })).toHaveAttribute("aria-current", "page");
  await expect(types.getByRole("link", { name: "EPF" })).toHaveAttribute("aria-current", "page");
  await types.getByRole("link", { name: "All" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Other assets" })).toBeVisible();

  await link("Family portfolio").click();
  await expect(page.getByRole("heading", { level: 1, name: "Family portfolio" })).toBeVisible();
  await expect(tabs).toHaveCount(0);
  await link("Investments").click();
  await expect(page.getByRole("heading", { level: 1, name: "My portfolio" })).toBeVisible();

  await menu.getByRole("button", { name: "Show what is in Overview" }).click();
  await link("Spending").click();
  await expect(page.getByRole("heading", { level: 1, name: "Spending" })).toBeVisible();
  await expect(link("Family portfolio")).toBeVisible(); // stays open until it is closed by hand
  await menu.getByRole("button", { name: "Hide what is in Investments" }).click();
  await expect(link("Family portfolio")).toHaveCount(0);
  await link("Overview").click();
  await expect(link("Dashboard")).toHaveAttribute("aria-current", "page");
  await menu.getByRole("button", { name: "Hide what is in Overview" }).click();
  await expect(link("Goals")).toHaveCount(0);
  await expect(link("Overview")).toHaveClass(/active/);
});

test("a folded menu opens a section beside its icon", async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await open(page, "/accounts");
  await page.locator(".side").getByRole("button", { name: "Overview" }).click();
  const list = page.getByRole("menu", { name: "Overview" });
  await expect(list).toBeInViewport({ ratio: 1 });
  await expect(list.locator("[aria-current]")).toHaveCount(0);
  expect((await list.boundingBox())!.x).toBeGreaterThan(56);
  await list.getByRole("menuitem", { name: "Goals" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
});

test("an action leads to its transaction, framed and in view", async ({ page }) => {
  await open(page, "/activity");
  await page.locator('.activity a[href*="show="]').click();
  await expect(page.getByRole("tab", { name: "Transaction history" })).toHaveAttribute("aria-selected", "true");
  const row = page.locator('tr[aria-current="true"]');
  await expect(row).toContainText("26 Nov 2026");
  await expect(row).toBeInViewport();
});

test("the tabs of the portfolio stay where they are when another one is opened", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/portfolio");
  const tabs = page.getByRole("tablist", { name: "Investments" });
  const card = page.locator(".tab-line");
  const before = [await tabs.boundingBox(), await card.boundingBox()];
  for (const name of ["SIPs", /Upcoming/, "Overview"]) {
    await page.getByRole("tab", { name }).click();
    expect([await tabs.boundingBox(), await card.boundingBox()]).toEqual(before);
  }
});

test("a price graph leaves no empty space below it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ["/funds/122639", "/stocks/INFY.NS"]) {
    await open(page, path);
    const empty = () =>
      page.locator(".fills").evaluate((card) => {
        const plot = card.querySelector(".plot svg")!.getBoundingClientRect();
        return card.getBoundingClientRect().bottom - plot.bottom;
      });
    await expect.poll(empty, path).toBeLessThan(32); // only the padding of the card
  }
});

for (const width of [1160, 1240, 1280, 1440, 1700]) {
  test(`what was bought and sold of a fund leaves room for its name at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await useRecording(page);
    await open(page, "/funds");
    await page.getByRole("tab", { name: "Holdings" }).click();
    await expect(page.locator(".traded-part", { hasText: "sold" }).first()).toBeAttached();
    expect(await problems(page)).toEqual([]);
    const name = await page.locator(".table-large tbody td:first-child a").first().boundingBox();
    expect(name!.width).toBeGreaterThan(90);
  });
}
