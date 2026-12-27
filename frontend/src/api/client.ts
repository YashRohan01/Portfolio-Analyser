/** Every request goes through here: it adds the access token and renews it once when it expires. */

/** The public id of a row: random text. The server never sends the row's number. */
export type Id = string;

const UNREACHABLE = "Can't reach the server. Check your connection and that the backend is running, then try again.";
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onLoggedOut: () => void = () => {};

/** The transaction that stops a change. `kind` is the tab of the transactions page that lists it. */
export type InTheWay = { id: Id; kind: "funds" | "stocks" | "etfs" | "other_assets"; on: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Seconds until the server takes the request again. */
    public retryAfter?: number,
    public inTheWay?: InTheWay,
  ) {
    super(message);
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setLoggedOutHandler(handler: () => void) {
  onLoggedOut = handler;
}

const PAUSES = [1, 3]; // seconds, when the server doesn't say how long to wait
const LONGEST_PAUSE = 20;

const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Only a clear "no" ends a session. A busy server or a lost connection is tried again, and then said in words. */
async function renew(): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${BASE_URL}/auth/refresh`, { method: "POST", credentials: "include" }).catch(() => null);
    if (response?.ok) {
      accessToken = (await response.json()).access_token;
      return true;
    }
    if (response?.status === 401 || response?.status === 403) {
      accessToken = null;
      return false;
    }
    const problem = response ? await readError(response) : new ApiError(0, UNREACHABLE);
    if (attempt === PAUSES.length) throw problem;
    await pause(Math.min(problem.retryAfter ?? PAUSES[attempt], LONGEST_PAUSE));
  }
}

/** Swap the refresh cookie for a new access token. Calls made at the same time share one request. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= renew().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Lists come in pages of this many rows. The server never sends more. */
export const PAGE = 30;
export type Paged<Row> = { total: number; items: Row[] };
export type PageFilter = { limit?: number; offset?: number };

type ValidationIssue = { loc: (string | number)[]; msg: string };

async function readError(response: Response): Promise<ApiError> {
  let message = "The server could not finish this. Wait a moment and try again. If it happens again, look at the backend log.";
  let inTheWay: InTheWay | undefined;
  try {
    const { detail, in_the_way } = (await response.json()) as { detail: string | ValidationIssue[]; in_the_way?: InTheWay };
    inTheWay = in_the_way;
    if (typeof detail === "string") message = detail;
    else message = detail.map((issue) => describeIssue(issue)).join(" ");
  } catch {
    if (response.status === 413) message = "This file is too large. Choose one under 15 MB.";
    else if (response.status === 502 || response.status === 504) message = "The server is not running. Start it with docker compose up.";
  }
  return new ApiError(response.status, message, Number(response.headers.get("Retry-After")) || undefined, inTheWay);
}

function describeIssue({ loc, msg }: ValidationIssue): string {
  const text = msg.replace(/^Value error, /, "");
  const field = loc.filter((part) => typeof part === "string" && part !== "body" && part !== "query").at(-1);
  if (!field || msg.startsWith("Value error")) return `${text}.`.replace(/\.\.$/, ".");
  const name = String(field).replaceAll("_", " ");
  return `${name[0].toUpperCase()}${name.slice(1)}: ${text}.`;
}

type Options = { method?: string; body?: unknown; form?: Record<string, string> };

async function call(path: string, options: Options): Promise<Response> {
  const send = () => {
    const headers: Record<string, string> = {};
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    let body: BodyInit | undefined;
    if (options.form) body = new URLSearchParams(options.form);
    else if (options.body instanceof FormData) body = options.body;
    else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    return fetch(`${BASE_URL}${path}`, { method: options.method ?? "GET", headers, body, credentials: "include" });
  };

  let response: Response;
  try {
    const hadToken = accessToken !== null;
    response = await send();
    if (response.status === 401 && hadToken && !path.startsWith("/auth/") && !path.startsWith("/users/me/")) {
      if (await refreshSession()) response = await send();
      else onLoggedOut();
    }
  } catch (problem) {
    throw problem instanceof ApiError ? problem : new ApiError(0, UNREACHABLE);
  }
  if (!response.ok) throw await readError(response);
  return response;
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const response = await call(path, options);
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** For something to save on the computer. */
export const requestFile = async (path: string): Promise<Blob> => (await call(path, {})).blob();

export function toQuery(params: Record<string, string | number | boolean | (string | number)[] | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    if (Array.isArray(value)) value.forEach((item) => query.append(key, String(item)));
    else query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}
