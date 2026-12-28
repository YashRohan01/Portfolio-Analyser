import { expect, type Page, test } from "@playwright/test";
import { open, useRecording } from "./app";

test.use({ viewport: { width: 1440, height: 900 } });

const LOGO = "/logos/source"; // asked once by the first logo on any page

/** What is asked of the server from here on, and the files that are loaded. */
function listen(page: Page) {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, search, hostname } = new URL(request.url());
    if (hostname !== "localhost" || pathname.endsWith(LOGO)) return;
    if (pathname.startsWith("/api/")) asked.push(pathname.replace("/api", "") + search);
    else if (pathname.endsWith(".js")) asked.push(pathname);
  });
  return asked;
}

/** Until nothing more is loaded ahead. */
async function untilQuiet(asked: string[]) {
  let before = -1;
  await expect
    .poll(
      () => {
        const isQuiet = asked.length > 0 && asked.length === before;
        before = asked.length;
        return isQuiet;
      },
      { intervals: [2500], timeout: 60_000 },
    )
    .toBe(true);
}

test("every page of the menu is ready before it is opened", async ({ page }) => {
  test.slow();
  await useRecording(page);
  const asked = listen(page);
  await open(page, "");
  await untilQuiet(asked);

  const hrefs = (where: string) =>
    page.locator(`${where} a`).evaluateAll((all) => all.map((link) => link.getAttribute("href")!));
  const late: Record<string, string[]> = {};
  const press = async (where: string, href: string) => {
    asked.length = 0;
    await page.locator(`${where} a[href="${href}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(".page-body")).toBeVisible();
    await page.waitForTimeout(300);
    if (asked.length) late[href] = [...asked];
  };
  const seen = new Set<string>();
  const menu = ":is(.side nav, .side .nest-head) >"; // the sections, not what is in them
  const tabs = ".page-tabs nav:first-child";
  for (const section of await hrefs(menu)) {
    await press(menu, section);
    const list = `.side .nest-head:has(a[href="${section}"]) + .nest-list`; // the others stay open too
    const inside = await hrefs(list);
    for (const href of inside.length ? inside : [section]) {
      if (inside.length) await press(list, href);
      seen.add(href);
      for (const tab of (await hrefs(tabs)).filter((other) => other !== href)) {
        await press(tabs, tab);
        seen.add(tab);
      }
    }
  }
  expect(seen.size).toBe(16);
  expect(late).toEqual({});
});

test("a page is loaded as soon as the mouse stops on a link to it", async ({ page }) => {
  await useRecording(page);
  const asked = listen(page);
  await open(page, "/wealth");
  await page.locator('.nest-list a[href$="/goals"]').hover();
  await expect.poll(() => asked).toContain("/goals?limit=30&offset=0");
  await expect(page).toHaveURL(/\/wealth$/);
});

test("somebody who saves data gets only what they open", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  await useRecording(page);
  const asked = listen(page);
  await open(page, "/account");
  asked.length = 0;
  await page.waitForTimeout(3000);
  expect(asked).toEqual([]);
});

test("a page of an older version is loaded again with the new one", async ({ page }) => {
  await useRecording(page);
  let isNew = false;
  await page.route(/\/static\/GoalsPage-.*\.js/, (route) => route.fulfill({ status: 404 })); // gone with the old version
  const triedAhead = page.waitForResponse(/\/static\/GoalsPage-.*\.js/);
  await open(page, "/wealth");
  await triedAhead; // which fails without anybody noticing
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // The new version has the same content here, but its files have other names
  await page.route(/\/demo\/goals$/, async (route) => {
    isNew = true;
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll("/static/", "/static-new/") });
  });
  await page.route(/\/static-new\//, async (route) => {
    const answer = await route.fetch({ url: route.request().url().replace("/static-new/", "/static/") });
    if (!route.request().url().endsWith(".js")) return route.fulfill({ response: answer });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll("static/", "static-new/") });
  });
  await page.locator('.nest-list a[href$="/goals"]').click();
  await expect.poll(() => isNew).toBe(true);
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
  await expect(page).toHaveURL(/\/goals$/);
});

test("a page that can't be loaded says so, and doesn't load again and again", async ({ page }) => {
  await useRecording(page);
  await page.route(/GoalsPage-.*\.js/, (route) => route.abort());
  let loads = 0;
  page.on("load", () => loads++);
  await open(page, "/wealth");
  await page.locator('.nest-list a[href$="/goals"]').click();
  await expect(page.getByRole("heading", { level: 1, name: "This page can't open yet" })).toBeVisible();
  await expect(page.locator("main").getByRole("button", { name: "Try again" })).toBeVisible();
  expect(loads).toBe(2);
});
