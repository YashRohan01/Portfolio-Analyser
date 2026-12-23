import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { refreshSession, request, setAccessToken, setLoggedOutHandler, toQuery } from "./client";

const fetchMock = vi.fn();
const reply = (status: number, body: unknown = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const paths = () => fetchMock.mock.calls.map(([url]) => url);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken("old");
});
afterEach(() => vi.unstubAllGlobals());

test("renews an expired token once and repeats the request", async () => {
  fetchMock
    .mockResolvedValueOnce(reply(401))
    .mockResolvedValueOnce(reply(200, { access_token: "new" }))
    .mockResolvedValueOnce(reply(200, { ok: true }));
  expect(await request("/mf/1")).toEqual({ ok: true });
  expect(paths()).toEqual(["/api/mf/1", "/api/auth/refresh", "/api/mf/1"]);
  expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe("Bearer new");
});

test("logs out when the session can't be renewed", async () => {
  const loggedOut = vi.fn();
  setLoggedOutHandler(loggedOut);
  fetchMock.mockImplementation(async () => reply(401, { detail: "Please log in again" }));
  await expect(request("/mf/1")).rejects.toThrow("Please log in again");
  expect(loggedOut).toHaveBeenCalledOnce();
});

test("a wrong password does not trigger a renewal", async () => {
  fetchMock.mockResolvedValueOnce(reply(401, { detail: "Wrong email or password" }));
  await expect(request("/auth/login", { method: "POST" })).rejects.toThrow("Wrong email or password");
  expect(fetchMock).toHaveBeenCalledOnce();
});

test("renewals started together share one request", async () => {
  fetchMock.mockResolvedValue(reply(200, { access_token: "new" }));
  await Promise.all([refreshSession(), refreshSession()]);
  expect(fetchMock).toHaveBeenCalledOnce();
});

describe("when a session can't be renewed right now", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const busy = () => new Response(JSON.stringify({ detail: "Too many requests" }), { status: 429, headers: { "Retry-After": "2" } });

  test("a busy server is asked again after the time it names", async () => {
    fetchMock.mockResolvedValueOnce(busy()).mockResolvedValueOnce(reply(200, { access_token: "new" }));
    const renewed = refreshSession();
    await vi.advanceTimersByTimeAsync(1900);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(200);
    expect(await renewed).toBe(true);
  });

  test("a lost connection never logs anybody out", async () => {
    const loggedOut = vi.fn();
    setLoggedOutHandler(loggedOut);
    fetchMock.mockResolvedValueOnce(reply(401)).mockRejectedValue(new TypeError("network"));
    const asked = expect(request("/mf/1")).rejects.toThrow("Can't reach the server");
    await vi.advanceTimersByTimeAsync(5000);
    await asked;
    expect(loggedOut).not.toHaveBeenCalled();
  });
});

test("explains problems in plain words", async () => {
  fetchMock.mockResolvedValueOnce(reply(422, { detail: [{ loc: ["body", "first_name"], msg: "Field required" }] }));
  await expect(request("/x")).rejects.toThrow("First name: Field required.");
  fetchMock.mockResolvedValueOnce(reply(422, { detail: [{ loc: ["body"], msg: "Value error, Pick a date" }] }));
  await expect(request("/x")).rejects.toThrow("Pick a date.");
  fetchMock.mockRejectedValueOnce(new TypeError("network"));
  await expect(request("/x")).rejects.toThrow("Can't reach the server");
});

test("builds query strings without empty values", () => {
  expect(toQuery({ a: 1, b: "", c: null, d: ["x", "y"] })).toBe("?a=1&d=x&d=y");
  expect(toQuery({})).toBe("");
});
