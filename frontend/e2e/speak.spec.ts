import { expect, test } from "@playwright/test";
import type { Part } from "../src/api/chat";
import { open, problems, useRecording } from "./app";
import { PAID, RAISED } from "./told";

test.use({
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
test.skip(({ browserName }) => browserName !== "chromium", "only Chromium has a made-up microphone");

test.beforeEach(({ page }) => useRecording(page).then(() => undefined));

test("the microphone of an account takes a change of all SIPs, and several transactions open their form", async ({ page }) => {
  const speak = async (parts: Part[]) => {
    await page.route("**/api/chat/spoken", (route) => route.fulfill({ json: { request_id: "r", transcript: "What was said", parts } }));
    await page.getByRole("button", { name: "Speak transactions" }).first().click();
    await expect(page.getByText("Listening")).toBeVisible();
    await expect.poll(() => problems(page), { timeout: 3000 }).toEqual([]);
    if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/listening.png` });
    await page.getByRole("button", { name: "Done speaking" }).click();
  };
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "/accounts/plNbX0ZbRIeKhiA3B7luBQ");
  await speak(RAISED);
  await expect(page.getByRole("heading", { name: "3 SIPs found" })).toBeInViewport();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-12-23T10:01:00+05:30")); // speaking has to wait a few seconds
  await speak(PAID);
  await expect(page.getByText("Transaction 1 of 3")).toBeInViewport();
  await page.getByRole("dialog", { name: "Add 3 transactions" }).getByRole("button", { name: "Next" }).click(); // the form lies on top of the chat
  await expect(page.getByText("Transaction 2 of 3")).toBeVisible();
});
