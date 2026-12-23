import { type QueryClient, useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Id } from "../api/client";
import { type LineChoice, type Part, type StatementGroup, statementsApi } from "../api/statements";
import { toast } from "./toasts";

export type Answer = Partial<LineChoice>;
export type Asked = { group: StatementGroup; part: Part };
/** An answer that didn't reach the server, to be shown and sent again. */
export type Unsaved = { answer: Answer; error: Error };

const keyOf = (id: Id) => ["sorting", id];

/** Loads the open statement again. Everything else is only marked as old, so it is loaded when it is next looked at. */
export async function reloadStatement(queries: QueryClient) {
  await queries.invalidateQueries({ refetchType: "none" });
  await queries.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith("statement") });
}

/**
 * Saves answers about a statement in the background, one after the other, so nobody waits for one before the next
 * question. One that fails goes to `onFailed`, or into a message once the page was left.
 */
export function useSorting(id: Id, onFailed: (asked: Asked, unsaved: Unsaved) => void, goBack: () => void) {
  const queries = useQueryClient();
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  const save = useMutation({
    mutationKey: keyOf(id),
    scope: { id: `sorting ${id}` },
    mutationFn: ({ asked: { group, part }, answer }: { asked: Asked; answer: Answer }) =>
      statementsApi.choose(id, { part, key: group.key, is_in: group.is_in, ...answer }),
    onError: (error, { asked, answer }) => {
      if (isHere.current) onFailed(asked, { answer, error });
      else toast(`Your answer about ${asked.group.payee ?? "a payment"} wasn't saved.`, { label: "Go back", run: goBack });
    },
    onSettled: () => {
      // This one still counts. The last of several answers reloads for all of them
      if (queries.isMutating({ mutationKey: keyOf(id) }) === 1) void reloadStatement(queries);
    },
  });
  return (asked: Asked, answer: Answer) => save.mutate({ asked, answer });
}

export const useIsSorting = (id: Id) => useIsMutating({ mutationKey: keyOf(id) }) > 0;
