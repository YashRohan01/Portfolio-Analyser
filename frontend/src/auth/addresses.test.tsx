import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { User } from "../api/auth";
import { App } from "../App";
import { fakeApi } from "../test/render";
import { UserPages } from "./UserPages";
import { isOutside, PAGES, takePlace, under } from "./addresses";
import { AuthProvider } from "./AuthContext";

// These tests are about addresses, so two small pages stand in for the real ones
vi.mock("../pages/DashboardPage", () => ({ DashboardPage: () => <h1>Dashboard of today</h1> }));
vi.mock("../pages/AccountsPage", async () => {
  const { Link } = await import("react-router-dom");
  return {
    AccountsPage: () => (
      <>
        <h1>All accounts</h1>
        <Link to="/accounts/Zk3vQ0aRkT9mXy7LwPd2-A">HDFC</Link>
      </>
    ),
  };
});
vi.mock("../pages/MoneyAccountPage", () => ({ MoneyAccountPage: () => <h1>One account</h1> }));

const asha = { email: "asha@example.com", first_name: "Asha", last_name: null, username: "asha", has_password: true, google_linked: false };
const address = () => location.pathname + location.search;

/** Opens the whole app at an address, signed in or not. */
function open(path: string, { user = asha as User, signedIn = true, answers = {} as Parameters<typeof fakeApi>[0] } = {}) {
  history.replaceState(null, "", path);
  const sent = fakeApi({
    "POST /auth/refresh": () => (signedIn ? { access_token: "token" } : new Response("{}", { status: 401 })),
    "POST /auth/login": { access_token: "token" },
    "POST /auth/logout": null,
    "GET /auth/config": { google: false },
    "GET /users/me": () => user,
    ...answers,
  });
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <AuthProvider>
        <UserPages>
          <App />
        </UserPages>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return sent;
}

async function logIn() {
  await userEvent.type(await screen.findByLabelText("Email"), "asha@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "password-of-asha");
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
}

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

// ---------- Which address a page has ----------

test.each([
  ["/", "/asha"],
  ["/accounts", "/asha/accounts"],
  ["/spending?month=2026-12#top", "/asha/spending?month=2026-12#top"],
  ["/asha", "/asha"],
  ["/asha/spending", "/asha/spending"],
  ["/ravi", "/asha"],
  ["/ravi/accounts", "/asha"],
  ["/nothing", "/asha"],
  ["/link-google", "/link-google"],
  ["/invites/abc", "/invites/abc"],
])("%s leads to %s", (path, wanted) => {
  expect(under("/asha", path)).toBe(wanted);
});

test("every page in App.tsx is known, so an old bookmark of it still works", () => {
  const paths = [...readFileSync("src/App.tsx", "utf8").matchAll(/path="\/([\w-]+)/g)].map((match) => match[1]);
  const doors = ["login", "register"];
  expect(paths.length).toBeGreaterThan(15);
  expect(paths.filter((word) => !PAGES.includes(word) && !doors.includes(word) && !isOutside(`/${word}`))).toEqual([]);
});

// ---------- Signed in ----------

test("the first page is under the username", async () => {
  open("/");
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
  expect(address()).toBe("/asha");
});

test("an old bookmark opens under the username, and so do links", async () => {
  open("/accounts");
  expect(await screen.findByText("All accounts")).toBeInTheDocument();
  expect(address()).toBe("/asha/accounts");
  const menu = within(screen.getByRole("navigation", { name: "Main" }));
  expect(menu.getByRole("link", { name: /^Transactions/ })).toHaveAttribute("href", "/asha/transactions");
  const tabs = within(screen.getByRole("navigation", { name: "Money" }));
  expect(tabs.getByRole("link", { name: "Recurring" })).toHaveAttribute("href", "/asha/recurring");
  await userEvent.click(screen.getByRole("link", { name: "HDFC" }));
  expect(await screen.findByText("One account")).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Money" })).not.toBeInTheDocument(); // it has a way back instead
  expect(menu.getByRole("link", { name: /^Money/ })).toHaveClass("active");
  expect(address()).toBe("/asha/accounts/Zk3vQ0aRkT9mXy7LwPd2-A");
});

test("the address of somebody else shows the own dashboard and asks for nothing of theirs", async () => {
  const sent = open("/ravi/accounts");
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
  expect(address()).toBe("/asha");
  expect(sent.filter(({ url }) => url.includes("ravi"))).toEqual([]);
});

test("going back to an address from before signing in stays under the username", async () => {
  open("/asha/accounts");
  await screen.findByText("All accounts");
  act(() => {
    history.replaceState(null, "", "/login");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
  expect(address()).toBe("/asha");
});

test("going back works from the moment the page is there", async () => {
  // As soon as React has drawn the page, before anything that it does afterwards
  const left = new Promise<void>((resolve) => {
    const watcher = new MutationObserver(() => {
      if (!document.body.textContent?.includes("All accounts")) return;
      watcher.disconnect();
      history.replaceState(null, "", "/login");
      window.dispatchEvent(new PopStateEvent("popstate"));
      resolve();
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  });
  open("/asha/accounts");
  await left;
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
});

// ---------- Signing in and out ----------

test("whoever has to log in first returns to the page they wanted", async () => {
  open("/asha/accounts?tab=2", { signedIn: false });
  await logIn();
  expect(await screen.findByText("All accounts")).toBeInTheDocument();
  expect(address()).toBe("/asha/accounts?tab=2");
  expect(takePlace()).toBeNull(); // only once
});

test("after an ordinary login the address is the username", async () => {
  open("/login", { signedIn: false });
  await logIn();
  expect(await screen.findByText("Dashboard of today")).toBeInTheDocument();
  expect(address()).toBe("/asha");
});

test("a wrong password says how many tries are left, and later when to try again", async () => {
  const says = [
    { status: 401, detail: "Wrong email or password. 1 try left." },
    { status: 429, detail: "Too many wrong passwords. Try again in 15 minutes." },
  ];
  open("/login", {
    signedIn: false,
    answers: {
      "POST /auth/login": () => {
        const { status, detail } = says.shift()!;
        return new Response(JSON.stringify({ detail }), { status });
      },
    },
  });
  await logIn();
  expect(await screen.findByText("Wrong email or password. 1 try left.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect(await screen.findByText("Too many wrong passwords. Try again in 15 minutes.")).toBeInTheDocument();
});

// ---------- Choosing a username ----------

const nobody: User = { ...asha, username: null };

test("a user without a username chooses one before anything else", async () => {
  const user = { ...nobody };
  const sent = open("/accounts", {
    user,
    answers: {
      "GET /users/me/username/check": (_: unknown, url: URL) => ({ username: url.searchParams.get("username"), problem: null }),
      "PUT /users/me/username": ({ username }: { username: string }) => {
        user.username = username;
        return user;
      },
    },
  });
  expect(await screen.findByRole("heading", { name: "Choose your username" })).toBeInTheDocument();
  expect(screen.queryByText("All accounts")).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Username"), "Asha_S");
  expect(await screen.findByText("asha_s is free")).toBeInTheDocument();
  expect(document.querySelector(".address")).toHaveTextContent(`${location.host}/asha_s`);
  await userEvent.click(screen.getByRole("button", { name: "Use this username" }));
  expect(await screen.findByText("All accounts")).toBeInTheDocument();
  expect(address()).toBe("/asha_s/accounts");
  expect(sent.find(({ call }) => call === "PUT /users/me/username")!.body).toEqual({ username: "asha_s" });
});

test("a taken username says so once, and can't be sent", async () => {
  const taken = "Somebody already has this username. Try another one";
  const sent = open("/", { user: nobody, answers: { "GET /users/me/username/check": { username: "ravi", problem: taken } } });
  await userEvent.type(await screen.findByLabelText("Username"), "ravi");
  expect(await screen.findByText("Choose another username")).toBeInTheDocument();
  await userEvent.tab();
  expect(screen.getAllByText(taken)).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Use this username" }));
  expect(sent.filter(({ call }) => call.startsWith("PUT"))).toEqual([]);
});

test("a name that is too short is not looked up", async () => {
  const sent = open("/", { user: nobody });
  await userEvent.type(await screen.findByLabelText("Username"), "ab");
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(sent.filter(({ call }) => call.includes("username"))).toEqual([]);
});

test("somebody signed in with the wrong account can log out instead", async () => {
  open("/accounts", { user: nobody });
  await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeInTheDocument());
  expect(address()).toBe("/login");
});
