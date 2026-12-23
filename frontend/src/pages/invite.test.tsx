import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth/AuthContext";
import { UserPages } from "../auth/UserPages";
import { fakeApi } from "../test/render";

vi.mock("./DashboardPage", () => ({ DashboardPage: () => <h1>Dashboard of today</h1> }));
vi.mock("./FamilyPage", () => ({ FamilyPage: () => <h1>All of us</h1> }));

const RAVI = { email: "ravi@example.com", first_name: "Ravi", last_name: null, username: "ravi", has_password: true, google_linked: false };
const VIEW = {
  id: "i",
  family_name: "The Sharmas",
  invited_by: "Asha Sharma",
  members: ["Asha Sharma"],
  expires_on: "2024-02-07",
  leaves_first: null,
};
const address = () => location.pathname + location.hash;

/** The whole app, opened with the link of an invite. */
function open({ path = "/invites#t0k", signedIn = true, answers = {} as Parameters<typeof fakeApi>[0] } = {}) {
  history.replaceState(null, "", path);
  const sent = fakeApi({
    "POST /auth/refresh": () => (signedIn ? { access_token: "token" } : new Response("{}", { status: 401 })),
    "POST /auth/login": { access_token: "token" },
    "POST /auth/logout": null,
    "GET /auth/config": { google_enabled: false },
    "GET /users/me": RAVI,
    "POST /family/invites/view": VIEW,
    ...answers,
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <UserPages>
          <App />
        </UserPages>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return sent;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

test("it says who asks and what is shared, and joins only after accepting", async () => {
  const sent = open({ answers: { "POST /family/invites/accept": null } });
  expect(await screen.findByText("Join The Sharmas?")).toBeInTheDocument();
  expect(screen.getByText(/Asha Sharma invited you/)).toBeInTheDocument();
  expect(screen.getByText(/your bank accounts, spending, statements and loans/)).toBeInTheDocument();
  expect(sent.some(({ call }) => call.endsWith("/accept"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Accept and share" }));
  expect(await screen.findByText("All of us")).toBeInTheDocument();
  expect(address()).toBe("/ravi/family");
  expect(sent.find(({ call }) => call.endsWith("/accept"))?.body).toEqual({ token: "t0k" });
});

test("declining leads to the own dashboard", async () => {
  const sent = open({ answers: { "POST /family/invites/decline": null } });
  await userEvent.click(await screen.findByRole("button", { name: "Decline" }));
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
  expect(sent.some(({ call }) => call.endsWith("/accept"))).toBe(false);
});

test("somebody who is not logged in comes back to the invite", async () => {
  const sent = open({ signedIn: false });
  await userEvent.click(await screen.findByRole("link", { name: "Log in to see the invite" }));
  expect(sent.some(({ call }) => call.includes("/family"))).toBe(false);
  await userEvent.type(await screen.findByLabelText("Email"), RAVI.email);
  await userEvent.type(screen.getByLabelText("Password"), "password-of-ravi");
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByRole("heading", { name: "Join The Sharmas?" })).toBeInTheDocument();
  expect(address()).toBe("/invites#t0k");
});

test("the token is never part of an address that is sent", async () => {
  const sent = open();
  await screen.findByRole("heading", { name: "Join The Sharmas?" });
  expect(sent.filter(({ url }) => url.includes("t0k"))).toEqual([]);
});

test("the wrong account can be changed, and the invite is still there afterwards", async () => {
  const detail = "This invite is for another account. Log in with the one it was sent to.";
  open({ answers: { "POST /family/invites/view": () => new Response(JSON.stringify({ detail }), { status: 403 }) } });
  expect(await screen.findByText(detail)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Log in with another account" }));
  expect(await screen.findByLabelText("Email")).toBeInTheDocument();
  await waitFor(() => expect(sessionStorage.getItem("kosha.return")).toBe("/invites#t0k"));
});

test("an invite that ended says so", async () => {
  const detail = "This invite no longer works. Ask for a new one.";
  open({ answers: { "POST /family/invites/view": () => new Response(JSON.stringify({ detail }), { status: 404 }) } });
  expect(await screen.findByText(detail)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Log in with another account" })).not.toBeInTheDocument();
});

test("in another family already: it has to be left first", async () => {
  open({ answers: { "POST /family/invites/view": { ...VIEW, leaves_first: "Vermas" } } });
  expect(await screen.findByText(/You are in the family “Vermas”/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Accept and share" })).not.toBeInTheDocument();
});

test("a link without its token says how to open it", async () => {
  const sent = open({ path: "/invites" });
  expect(await screen.findByRole("heading", { name: "This link is not complete" })).toBeInTheDocument();
  expect(sent.some(({ call }) => call.includes("/family"))).toBe(false);
});
