import { App } from "@capacitor/app";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { goBack, pathOf } from "./behaviour";

vi.mock("@capacitor/app", () => ({ App: { minimizeApp: vi.fn(async () => undefined), addListener: vi.fn() } }));

const back = vi.spyOn(history, "back").mockImplementation(() => undefined);
beforeEach(() => void vi.clearAllMocks());
afterEach(() => void (document.body.innerHTML = ""));

test("back closes the dialog on top before it leaves the page", () => {
  document.body.innerHTML = "<dialog open></dialog><dialog open></dialog>";
  const cancelled = [...document.querySelectorAll("dialog")].map((dialog) => {
    const heard = vi.fn();
    dialog.addEventListener("cancel", heard);
    return heard;
  });
  history.replaceState({ idx: 1 }, "");
  goBack();
  expect(cancelled[0]).not.toHaveBeenCalled();
  expect(cancelled[1]).toHaveBeenCalledOnce();
  expect(back).not.toHaveBeenCalled();
});

test("back goes one page back, and leaves the app on the first page", () => {
  history.replaceState({ idx: 1 }, "");
  goBack();
  expect(back).toHaveBeenCalledOnce();
  expect(App.minimizeApp).not.toHaveBeenCalled();
  history.replaceState({ idx: 0 }, "");
  goBack();
  expect(App.minimizeApp).toHaveBeenCalledOnce();
});

test("a link from an email leads to its page in the app, with the invite's token", () => {
  expect(pathOf("https://kosh.example/invites#abc123")).toBe("/invites#abc123");
  expect(pathOf("https://kosh.example/confirm-email#abc123")).toBe("/confirm-email#abc123");
  for (const link of ["not a link", "https://kosh.example/transactions", "http://kosh.example/invites", "https://kosh.example//evil.example/invites", "javascript:alert(1)"])
    expect(pathOf(link), link).toBeNull();
});
