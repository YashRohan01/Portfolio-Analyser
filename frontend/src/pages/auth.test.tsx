import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AuthProvider } from "../auth/AuthContext";
import { fakeApi, show } from "../test/render";
import { ConfirmEmailPage, LoginPage, RegisterPage } from "./AuthPages";

beforeEach(() => fakeApi({}));
afterEach(() => vi.unstubAllGlobals());

const open = (page: "login" | "register") => show(<AuthProvider>{page === "login" ? <LoginPage /> : <RegisterPage />}</AuthProvider>);

test("the application is called Kosh, also in the browser tab", async () => {
  open("login");
  expect(await screen.findByText("Kosh")).toBeInTheDocument();
  expect(screen.getByText(/Kosh is Hindi for treasury/)).toBeInTheDocument();
  expect(readFileSync("index.html", "utf8")).toContain("<title>Kosh</title>");
});

// jsdom has no animations, and React then listens to the older name of the event
const timeIsUp = (step: HTMLElement) => fireEvent(step.querySelector(".tour-time")!, new Event("webkitAnimationEnd", { bubbles: true }));

test("the tour moves on by itself, and a press on a step shows it at once", async () => {
  open("login");
  const step = (name: RegExp) => screen.getByRole("button", { name });
  expect(await screen.findByText("Kotak Zen")).toBeInTheDocument();
  timeIsUp(step(/^1\./));
  expect(step(/^2\./)).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Food delivery")).toBeInTheDocument();
  await userEvent.click(step(/^3\./));
  expect(screen.getByText("Net worth")).toBeInTheDocument();
  timeIsUp(step(/^3\./));
  expect(step(/^1\./)).toHaveAttribute("aria-pressed", "true");
});

test("the motion can be stopped and started again", async () => {
  open("login");
  await userEvent.click(await screen.findByRole("button", { name: "Pause the motion" }));
  expect(screen.getByRole("region", { name: "How it works" })).toHaveClass("paused");
  await userEvent.click(screen.getByRole("button", { name: "Play the motion" }));
  expect(screen.getByRole("region", { name: "How it works" })).not.toHaveClass("paused");
});

test("a password can be shown while typing it", async () => {
  open("login");
  const password = await screen.findByLabelText("Password");
  expect(password).toHaveAttribute("type", "password");
  await userEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(password).toHaveAttribute("type", "text");
});

test("a new password shows when it is long enough", async () => {
  open("register");
  const password = await screen.findByLabelText("Password");
  const rule = screen.getByText("At least 8 characters").closest(".rule")!;
  await userEvent.type(password, "1234567");
  expect(rule).not.toHaveClass("met");
  await userEvent.type(password, "8");
  expect(rule).toHaveClass("met");
});

test("sign-up says beforehand that there is a list", async () => {
  fakeApi({ "GET /auth/config": { google_enabled: false, sign_up_open: false } });
  open("register");
  expect(await screen.findByText(/Only people on the list can join/)).toBeInTheDocument();
});

const fillIn = async () => {
  await userEvent.type(await screen.findByLabelText("First name"), "Priya");
  await userEvent.type(screen.getByLabelText("Email"), "priya@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "long enough");
  await userEvent.click(screen.getByRole("button", { name: "Create account" }));
};
const OPEN = { google_enabled: true, sign_up_open: true, password_sign_up: true };

test("a new account is told to look in its email", async () => {
  const sent = fakeApi({ "GET /auth/config": OPEN, "POST /users/create-new-user": { awaits_confirmation: true } });
  open("register");
  await fillIn();
  expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  expect(screen.getByText(/We sent a link to priya@example.com/)).toBeInTheDocument();
  expect(sent.map(({ call }) => call)).not.toContain("POST /auth/login");
});

test("without email on the server, a new account is made with Google", async () => {
  fakeApi({ "GET /auth/config": { ...OPEN, password_sign_up: false } });
  open("register");
  expect(await screen.findByText("New accounts are made with Google here.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Continue with Google" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Password")).toBeNull();
});

const openLink = (answer: unknown) => {
  const sent = fakeApi({ "GET /auth/config": OPEN, "POST /auth/confirm-email": answer });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/confirm-email#t0k"]}>
        <ConfirmEmailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
};

test("the link in the email confirms the address", async () => {
  const sent = openLink(null);
  expect(await screen.findByRole("heading", { name: "Your email is confirmed" })).toBeInTheDocument();
  expect(sent.find(({ call }) => call === "POST /auth/confirm-email")?.body).toEqual({ token: "t0k" });
});

test("an old link says what to do", async () => {
  openLink(new Response(JSON.stringify({ detail: "This link no longer works." }), { status: 401 }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This link no longer works.");
  expect(screen.getByRole("link", { name: "Log in" })).toBeInTheDocument();
});

test("somebody whose Google account isn't on the list learns why they are back at the login", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/login?error=closed"]}>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Kosh is only open to people on its list");
});
