import { expect, type Page, test } from "@playwright/test";
import { open, problems, useRecording } from "./app";

const ACCOUNT = "plNbX0ZbRIeKhiA3B7luBQ";
const LONG = "NEFT-YESB0000001-SHREEBALAJIENTERPRISESANDGENERALMERCHANTS-000012345678901234567890-".repeat(3);
const GROUP = {
  key: "shree balaji",
  payee: "SHREE BALAJI ENTERPRISES AND GENERAL MERCHANTS PRIVATE LIMITED BENGALURU",
  is_in: false,
  count: 14,
  total: "1234567.89",
  since: "2026-11-02",
  until: "2026-12-15",
  kind: "EXPENSE",
  category_id: null,
  category_name: null,
  subcategory_name: null,
  is_mixed: true,
  other_account_id: null,
  note: null,
  notes_differ: true,
  reason: "UNKNOWN",
  same_as: null,
  sample: LONG,
};
const LINE = { ...GROUP, id: "71", line_date: "2026-12-01", description: LONG, amount: "-500.00", is_left_out: false };
const STATEMENT = {
  id: "5",
  account_id: ACCOUNT,
  account_name: "HDFC Salary",
  file_name: "december.pdf",
  status: "REVIEW",
  since: "2026-12-01",
  until: "2026-12-31",
  created_at: "2026-12-23T10:00:00Z",
  lines: 15,
  unread: 0,
  breaks: 0,
  has_balance: true,
  closing_balance: "9000.00",
  names_account: true,
  money_in: "0.00",
  money_out: "1234567.89",
  asks: 2,
  counts: { ASK: 15, SORTED: 0, KNOWN: 0, IMPORTED: 0, LEFT_OUT: 0 },
  duplicates: 0,
  can_start_here: false,
  starts_here: false,
  account_starts: "2026-12-01",
  kosh_balance: null,
};
const ANSWERS: Record<string, unknown> = {
  "": STATEMENT,
  "/groups": { total: 2, items: [GROUP, { ...GROUP, key: "meera", payee: "Meera" }] },
  "/all": { total: 1, items: [{ ...LINE, part: "ASK", balance: "8500.00", group: GROUP }] },
  "/lines": { total: 2, items: [LINE, { ...LINE, id: "72" }] },
};

/** Buttons and boxes of the card that lie on one another, and what reaches out of it. */
const collisions = (page: Page) =>
  page.locator("dialog[open]").evaluate((dialog) => {
    const found: string[] = [];
    if (dialog.scrollWidth > dialog.clientWidth) found.push(`scrolls sideways by ${dialog.scrollWidth - dialog.clientWidth}px`);
    // The buttons at the bottom stay there while the rest scrolls below them, so each part is looked at by itself
    for (const part of [".form-body", ".form-foot"]) {
      const things = ".question-about, .segments, .field-label, .field > label, .check, input[type=text], .button, summary";
      const all = [...dialog.querySelectorAll(`${part} :is(${things})`)];
      const boxes = all.map((one) => ({ one, box: one.getBoundingClientRect() }));
      for (const [index, a] of boxes.entries())
        for (const b of boxes.slice(index + 1)) {
          if (a.one.contains(b.one) || b.one.contains(a.one)) continue;
          const wide = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
          const high = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
          if (wide > 1 && high > 1) found.push(`"${a.one.textContent?.slice(0, 30)}" lies on "${b.one.textContent?.slice(0, 30)}"`);
        }
    }
    return found;
  });

for (const [width, height] of [
  [320, 640],
  [360, 740],
  [667, 375],
  [834, 1194],
  [1280, 720],
]) {
  test(`the card for sorting fits at ${width} by ${height}, also with long texts`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await useRecording(page);
    await page.route(/\/api\/statements\/5/, (route) =>
      route.fulfill({ json: ANSWERS[new URL(route.request().url()).pathname.replace("/api/statements/5", "")] }),
    );
    await page.route(/\/api\/categories\/suggestion/, (route) =>
      route.fulfill({ json: { category_id: null, reason: "UNKNOWN", options: [] } }),
    );
    await page.route(/\/api\/entries\/notes/, (route) =>
      route.fulfill({ json: [{ note: "Flat rent" }, { note: `Flat ${LONG}`.slice(0, 200) }] }),
    );
    await open(page, "/statements/5");
    await page.getByRole("button", { name: "Sort one by one" }).click();
    const card = page.getByRole("dialog");
    await expect(card.getByRole("combobox", { name: "Category" })).toBeAttached();
    const fits = async () => {
      expect(await collisions(page)).toEqual([]);
      expect(await problems(page)).toEqual([]);
      await expect(card.getByRole("button", { name: /^Save/ })).toBeInViewport({ ratio: 1 });
    };
    await fits();

    await card.getByRole("button", { name: "Show all of it" }).click();
    await card.getByText("Sort single payments").click();
    await card.getByRole("checkbox", { name: /₹500/ }).first().click();
    await expect(card.getByRole("button", { name: "Save 1 payment" })).toBeVisible();
    await fits();

    const note = card.getByRole("combobox", { name: "Note" });
    await note.fill("flat");
    await expect(card.getByRole("option", { name: "Flat rent" })).toBeInViewport();
    await expect(note).toBeInViewport({ ratio: 1 });
    await card.getByRole("option", { name: "Flat rent" }).click();
    await expect(note).toHaveValue("Flat rent");

    await card.getByRole("button", { name: "Between my accounts" }).click();
    await expect(card.locator("label", { hasText: "It went to" })).toBeAttached();
    await fits();
  });
}
