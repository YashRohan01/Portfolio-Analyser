import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AppVersion, UpdateNotice } from "./Updates";
import { phone } from "./phone";

vi.mock("./phone", () => ({ isApp: true, phone: { version: vi.fn(), installUpdate: vi.fn() } }));
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UpdateNotice />
      <dl>
        <AppVersion />
      </dl>
    </QueryClientProvider>,
  );
beforeEach(() => void vi.clearAllMocks());

test("the newest version says nothing above the page", async () => {
  vi.mocked(phone.version).mockResolvedValue({ name: "5.0.7", has_update: false });
  show();
  expect(await screen.findByText("5.0.7, the newest")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
});

test("a newer version installs at a press, and a failure says why and can be tried again", async () => {
  vi.mocked(phone.version).mockResolvedValue({ name: "5.0.7", has_update: true });
  vi.mocked(phone.installUpdate).mockRejectedValueOnce(new Error("The new version didn't arrive whole. Try again."));
  show();
  await userEvent.click(await screen.findByRole("button", { name: "Update" }));
  expect(await screen.findByText("The new version didn't arrive whole. Try again.")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Update" }));
  expect(phone.installUpdate).toHaveBeenCalledTimes(2);
});
