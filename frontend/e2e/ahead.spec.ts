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

  const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  const names = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!));
  expect(names.length).toBeGreaterThan(14);
  const late: Record<string, string[]> = {};
  for (const href of names.filter((href) => !href.includes("/kinds/"))) {
    asked.length = 0;
    await page.locator(`nav[aria-label=Main] a[href="${href}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(".page-body")).toBeVisible();
    await page.waitForTimeout(300);
    if (asked.length) late[href] = [...asked];
  }
  expect(late).toEqual({});
});

test("a page is loaded as soon as the mouse stops on a link to it", async ({ page }) => {
  await useRecording(page);
  const asked = listen(page);
  await open(page, "/account");
  await page.locator('nav[aria-label=Main] a[href$="/goals"]').hover();
  await expect.poll(() => asked).toContain("/goals?limit=30&offset=0");
  await expect(page).toHaveURL(/\/account$/);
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

test("a page whose file is gone is loaded again with the new version", async ({ page }) => {
  await useRecording(page);
  let isGone = true;
  const missing = { status: 404, headers: { "Cache-Control": "no-store" } }; // a new version has other file names
  await page.route(/GoalsPage-.*\.js/, (route) => (isGone ? route.fulfill(missing) : route.continue()));
  const triedAhead = page.waitForResponse(/GoalsPage-.*\.js/);
  await open(page, "/account");
  await triedAhead; // which fails without anybody noticing
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  page.on("request", (request) => {
    if (request.isNavigationRequest()) isGone = false; // everything is loaded again, now from the new version
  });
  await page.locator('nav[aria-label=Main] a[href$="/goals"]').click();
  await expect.poll(() => isGone).toBe(false);
  const seen: string[] = [];
  page.on("console", (m) => seen.push(`console ${m.text()}`));
  page.on("pageerror", (e) => seen.push(`error ${e.message}`));
  page.on("framenavigated", (f) => seen.push(`navigated ${f.url()}`));
  page.on("response", (r) => seen.push(`${r.status()} ${new URL(r.url()).pathname}`));
  page.on("requestfailed", (r) => seen.push(`failed ${r.url()} ${r.failure()?.errorText}`));
  await page.waitForTimeout(4000);
  console.log("SEEN", page.url(), JSON.stringify(seen.slice(0, 60)), (await page.locator("body").innerText()).slice(0, 600));
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
  await expect(page).toHaveURL(/\/goals$/);
});
