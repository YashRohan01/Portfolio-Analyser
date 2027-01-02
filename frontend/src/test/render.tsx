import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

export function show(ui: ReactNode, at = "/") {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type Answer = unknown | ((body: any, url: URL) => unknown);

/** Answers API calls by "METHOD /path" (without the query) and records what was sent. */
export function fakeApi(answers: Record<string, Answer>) {
  const sent: { call: string; url: string; body: any }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const call = `${init.method ?? "GET"} ${url.replace(/^\/api/, "").split("?")[0]}`;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : (init.body ?? undefined);
    sent.push({ call, url, body });
    if (!(call in answers)) return new Response(JSON.stringify({ detail: `No answer for ${call}` }), { status: 404 });
    const answer = answers[call];
    const result = typeof answer === "function" ? await answer(body, new URL(url, "http://test")) : answer;
    if (result instanceof Response) return result;
    return new Response(result === null ? null : JSON.stringify(result), { status: result === null ? 204 : 200 });
  });
  return sent;
}
