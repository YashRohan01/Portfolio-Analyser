import { ApiError } from "../api/client";

/** The server said that it lost its database for now, and when to ask again. */
const isPassing = (error: unknown) => error instanceof ApiError && error.status === 503 && !!error.retryAfter;

/** What a page does when it can't load something. A refused request stays refused. */
export const recovery = {
  retry: (count: number, error: Error) =>
    count < (isPassing(error) ? 4 : 2) && error instanceof ApiError && (error.status === 0 || error.status >= 500),
  /** Goes on asking after that, so the page comes back by itself. */
  refetchInterval: (query: { state: { error: unknown } }) => (isPassing(query.state.error) ? 10_000 : (false as const)),
};
