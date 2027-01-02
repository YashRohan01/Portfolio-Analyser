import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { authApi } from "../api/auth";
import { refreshSession, request, setAccessToken } from "../api/client";
import { AuthProvider } from "../auth/AuthContext";
import { keepFile } from "../lib/keepFile";
import { LinkGooglePage, LoginPage } from "../pages/AuthPages";
import { backendAt } from "./MyComputer";
import { phone } from "./phone";

vi.mock("./phone", () => ({
  isApp: true,
  phone: { keepSession: vi.fn(), renew: vi.fn(), endSession: vi.fn(), chooseGoogleAccount: vi.fn(), saveFile: vi.fn(), server: vi.fn(), moveServer: vi.fn() },
}));

const SESSION = { access_token: "access", refresh_token: "refresh" };
const ATTEMPT = { client_id: "web-id", nonce: "n", attempt: "a" };
const PEOPLE = { google_enabled: true, sign_up_open: true };
const fetchMock = vi.fn();
let answers: Record<string, unknown>;

const bodyOf = (path: string) => JSON.parse(fetchMock.mock.calls.find(([url]) => url === `/api${path}`)![1].body);

beforeEach(() => {
  vi.clearAllMocks();
  setAccessToken(null);
  answers = { "GET /auth/config": PEOPLE };
  fetchMock.mockImplementation(async (url: string, { method }: RequestInit) => {
    const answer = answers[`${method} ${url.replace("/api", "")}`];
    return new Response(JSON.stringify(answer ?? { detail: "Not found" }), { status: answer ? 200 : 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(phone.renew).mockResolvedValue({ access_token: null });
  vi.mocked(phone.keepSession).mockResolvedValue();
  vi.mocked(phone.endSession).mockResolvedValue();
  vi.mocked(phone.server).mockResolvedValue({ address: "https://kosh.example/api", can_change: false });
});
afterEach(() => vi.unstubAllGlobals());

const openLogin = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/login"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/link-google" element={<LinkGooglePage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

test("the phone keeps the login, and no cookie is used", async () => {
  answers["POST /auth/app/login"] = SESSION;
  await authApi.login("asha@example.com", "secret-password");
  expect(phone.keepSession).toHaveBeenCalledWith(SESSION);
  expect(fetchMock.mock.calls[0][1].credentials).toBe("omit");
});

test("an expired token is renewed by the phone", async () => {
  setAccessToken("old");
  vi.mocked(phone.renew).mockResolvedValue({ access_token: "new" });
  fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 })).mockResolvedValueOnce(new Response("{}"));
  await request("/wealth");
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/wealth", "/api/wealth"]);
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer new");
});

test("no connection is said in words that fit a phone", async () => {
  vi.useFakeTimers();
  vi.mocked(phone.renew).mockRejectedValue(new Error("timeout"));
  const refused = expect(refreshSession()).rejects.toThrow("Can't reach Kosh. Check your internet connection, then try again.");
  await vi.runAllTimersAsync();
  await refused;
  vi.useRealTimers();
});

test("Google login uses Android's own list of accounts", async () => {
  answers["GET /auth/app/google"] = ATTEMPT;
  answers["POST /auth/app/google"] = { session: SESSION, link_token: null };
  vi.mocked(phone.chooseGoogleAccount).mockResolvedValue({ id_token: "signed" });
  openLogin();
  await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
  await vi.waitFor(() => expect(phone.keepSession).toHaveBeenCalledWith(SESSION));
  expect(phone.chooseGoogleAccount).toHaveBeenCalledWith({ client_id: "web-id", nonce: "n" });
});

test("an account with a password asks for it once before Google is connected", async () => {
  answers["GET /auth/app/google"] = ATTEMPT;
  answers["POST /auth/app/google"] = { session: null, link_token: "link" };
  answers["POST /auth/app/google/link"] = SESSION;
  vi.mocked(phone.chooseGoogleAccount).mockResolvedValue({ id_token: "signed" });
  openLogin();
  await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
  await screen.findByText(/Enter that password once/);
  await userEvent.type(screen.getByLabelText("Password"), "secret-password{Enter}");
  await vi.waitFor(() => expect(phone.keepSession).toHaveBeenCalledWith(SESSION));
  expect(bodyOf("/auth/app/google/link")).toEqual({ password: "secret-password", link_token: "link" });
});

test("closing the list of accounts is not an error, but a phone without one is", async () => {
  answers["GET /auth/app/google"] = ATTEMPT;
  vi.mocked(phone.chooseGoogleAccount).mockResolvedValueOnce({ id_token: null });
  openLogin();
  const button = await screen.findByRole("button", { name: "Continue with Google" });
  await userEvent.click(button);
  await vi.waitFor(() => expect(button).toBeEnabled());
  expect(screen.queryByRole("alert")).toBeNull();
  vi.mocked(phone.chooseGoogleAccount).mockRejectedValueOnce(new Error("No Google account is ready on this phone."));
  await userEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("No Google account is ready on this phone.");
});

test("a statement is saved where the user says", async () => {
  vi.mocked(phone.saveFile).mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: false });
  const file = new Blob(["Date,Amount\n"], { type: "text/csv;charset=utf-8" });
  expect(await keepFile(file, "Kotak.csv")).toBe(true);
  expect(phone.saveFile).toHaveBeenCalledWith({ name: "Kotak.csv", type: "text/csv", base64: btoa("Date,Amount\n") });
  expect(await keepFile(file, "Kotak.csv")).toBe(false);
});

test.each([
  ["192.168.1.5", "http://192.168.1.5:5173/api"],
  [" 192.168.1.5:5173 ", "http://192.168.1.5:5173/api"],
  ["http://asha-pc:5173/", "http://asha-pc:5173/api"],
  ["10.0.2.2:8000", "http://10.0.2.2:8000"],
  ["https://kosh.example", "https://kosh.example/api"],
  ["kosh-ab12.onrender.com", "https://kosh-ab12.onrender.com/api"],
  ["kosh.example/login", "https://kosh.example/api"],
  ["", null],
  ["my computer", null],
])("the address %j leads to %j", (typed, backend) => expect(backendAt(typed)).toBe(backend));

test("a released app doesn't ask where Kosh runs", async () => {
  openLogin();
  await screen.findByRole("button", { name: "Log in" });
  expect(screen.queryByText(/Kosh runs at/)).toBeNull();
});

test("a test version moves to the computer that somebody names", async () => {
  vi.mocked(phone.server).mockResolvedValue({ address: "http://localhost:8000", can_change: true });
  vi.mocked(phone.moveServer).mockRejectedValue(new Error("timeout"));
  openLogin();
  expect(await screen.findByText(/Kosh runs at localhost:8000/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Change" }));
  await userEvent.type(screen.getByLabelText("Address of your computer"), "192.168.1.5");
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(phone.moveServer).toHaveBeenCalledWith({ address: "http://192.168.1.5:5173/api" });
  expect(await screen.findByText(/Kosh doesn't answer at 192.168.1.5:5173/)).toBeInTheDocument();
});
