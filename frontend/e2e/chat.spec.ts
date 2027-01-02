import { expect, type Page, test } from "@playwright/test";
import type { ChatAnswer, Part } from "../src/api/chat";
import { open, problems, useRecording } from "./app";

const terms = (amount: string | null, more = {}) => ({
  amount,
  quantity: null,
  frequency: "Every month",
  interval_count: 1,
  interval_unit: "MONTH" as const,
  next_date: "2027-01-05",
  end_date: null,
  account_name: "HDFC Salary",
  status: "ACTIVE" as const,
  ...more,
});
const sip = (name: string, from: string, to: string) => ({
  kind: "SIP" as const,
  ref: name,
  name,
  sip_kind: "FUND" as const,
  issuer: null,
  before: terms(from),
  after: terms(to),
  change: { sip_id: name, amount: to },
  is_sure: true,
});
const RAISED: Part[] = [
  {
    type: "PAYMENTS",
    changes: [
      sip("Parag Parikh Flexi Cap Fund - Direct Plan - Growth", "5000.00", "5500.00"),
      sip("Axis ELSS- Tax Saver Fund - Direct Plan - Growth Option", "5000.00", "5500.00"),
      sip("Nippon India Small Cap Fund - Direct Plan Growth Plan - Growth Option", "125000.00", "125500.00"),
    ],
    notes: [],
  },
];
const MANY: Part[] = [
  {
    type: "PAYMENTS",
    changes: [
      {
        ...sip("Netflix", "649.00", "649.00"),
        kind: "PAYMENT",
        sip_kind: null,
        after: terms("649.00", { status: "STOPPED", next_date: null }),
        change: { recurring_id: "n", status: "STOPPED" },
      },
      {
        ...sip("Rent", "18000.00", "19000.00"),
        kind: "PAYMENT",
        sip_kind: null,
        is_sure: false,
        after: terms("19000.00", { next_date: "2027-01-10", account_name: "ICICI Savings", end_date: "2027-12-31" }),
      },
    ],
    notes: ["Nothing called Hotstar repeats in Kosh."],
  },
  {
    type: "STEP",
    step: "ADD_RULE",
    title: "Category for Anthropic",
    before: null,
    after: "Bills › Subscriptions",
    ref: null,
    values: { name: "Anthropic", category_id: "c" },
  },
  {
    type: "DELETE",
    found: ["₹450 · 12 Dec 2026 · HDFC Salary", "₹320 · 8 Dec 2026 · HDFC Salary"].map((detail) => ({
      thing: "TRANSACTION",
      ref: detail,
      name: "Swiggy",
      detail,
      entry: null,
    })),
    total: 2,
    is_sure: false,
  },
  { type: "OPEN", text: "Here you go.", label: "Open Goals", to: "/goals" },
];

async function ask(page: Page, text: string, parts: Part[]) {
  const answer: ChatAnswer = { request_id: "r", transcript: text, parts };
  await page.route("**/api/chat", (route) => route.fulfill({ json: answer }));
  await page.getByRole("button", { name: "Ask Kosh" }).click();
  await page.getByLabel("Your message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".chat-said")).toHaveText(text);
}

const SIZES = [
  [320, 640],
  [360, 740],
  [768, 1024],
  [1440, 900],
];

let missing: string[];
test.beforeEach(async ({ page }) => {
  missing = await useRecording(page);
});
test.afterEach(() => expect(missing).toEqual([]));

for (const [what, text, parts] of [
  ["raised SIPs", "Increase all my mutual fund SIPs by 500 rupees", RAISED],
  ["several asks at once", "Cancel Netflix and Hotstar, and delete the Swiggy orders", MANY],
] as const)
  test(`${what} fit in the chat, old beside new`, async ({ page }) => {
    await open(page, "");
    await ask(page, text, parts as Part[]);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => problems(page), { message: `${width} by ${height}`, timeout: 3000 }).toEqual([]);
      await expect(page.getByLabel("Your message")).toBeInViewport({ ratio: 1 });
      const [before, after] = await page.locator(".terms").first().locator(".terms-side").all();
      expect((await before.boundingBox())!.y).toBe((await after.boundingBox())!.y);
      if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/chat-${what.split(" ")[0]}-${width}.png` });
    }
  });

test("a payment that stops says so", async ({ page }) => {
  await open(page, "");
  await ask(page, "Cancel Netflix", MANY);
  await expect(page.locator(".paying").first()).toContainText(/Until now₹649.*From now onStopped/);
});

test("a change by hand shows the same card", async ({ page }) => {
  await open(page, "/recurring");
  await page.getByRole("button", { name: "Actions for Rent" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Amount (₹)").fill("19500");
  await page.getByRole("button", { name: "Save changes" }).click();
  const card = page.getByRole("dialog", { name: "Is this right?" });
  await expect(card.getByText("₹18,000")).toBeVisible();
  await expect(card.getByText("₹19,500")).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => problems(page), { timeout: 3000 }).toEqual([]);
    if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/by-hand-${width}.png` });
  }
});
