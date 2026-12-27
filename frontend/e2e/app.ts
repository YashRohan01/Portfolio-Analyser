import { expect, type Page } from "@playwright/test";
import recorded from "./replies.json" with { type: "json" };

/** Answers recorded from the backend with made-up data, so these tests need no backend and see the same day every time. */
const replies = recorded.replies as Record<string, unknown>;
export const pages = recorded.pages;

export async function useRecording(page: Page) {
  const missing: string[] = [];
  await page.clock.setFixedTime(new Date("2026-12-23T10:00:00+05:30"));
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());
  await page.route("**/api/**", (route) => {
    const { pathname, search } = new URL(route.request().url());
    const path = pathname.replace("/api", "") + search;
    if (path === "/auth/refresh") return route.fulfill({ json: { access_token: "made-up" } });
    return path in replies
      ? route.fulfill({ json: replies[path] })
      : route.fulfill({ status: 404, json: { detail: `Not recorded: ${path}` } });
  });
  return missing;
}

export async function open(page: Page, path: string) {
  await page.goto(`/demo${path}`);
  await page.locator(".page-body").waitFor();
  await page.waitForLoadState("networkidle"); // nothing left to load
  await expect(page.locator(".ghost")).toHaveCount(0); // an outline fades out on top of the page, so a card is there twice
}

/** What reaches past the right edge, or is too small to read. */
export const problems = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 0) found.push(`the page scrolls sideways by ${wide}px`);
    for (const element of document.querySelectorAll<HTMLElement>("body *")) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (box.width <= 1 || box.height <= 1 || style.visibility === "hidden") continue;
      const name = `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""} "${element.textContent?.trim().slice(0, 30)}"`;
      if (["auto", "scroll"].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
        found.push(`${name} scrolls sideways`);
      const words = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (words && parseFloat(style.fontSize) < 12) found.push(`${name} is ${style.fontSize}`);
      if (element.matches(".button") && words && box.height > 60) found.push(`${name} wraps`);
    }
    return found;
  });
