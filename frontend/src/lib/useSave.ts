import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { isApp, phone } from "../app/phone";
import { toast } from "./toasts";

/** Hears of everything that is saved below it, such as in a form that the chat has opened. */
export const WhenSaved = createContext<(() => void) | null>(null);

/** A change to the portfolio. Every number on screen may depend on it, so everything is reloaded. */
export function useSave<Input, Output>(
  save: (input: Input) => Promise<Output>,
  onSaved?: (output: Output) => void,
  /** Shown for a few seconds once it is saved. */
  message?: string | ((input: Input) => string),
) {
  const queries = useQueryClient();
  const tell = useContext(WhenSaved);
  return useMutation({
    mutationFn: save,
    onSuccess: async (output, input) => {
      if (message) toast(typeof message === "string" ? message : message(input));
      if (isApp) void phone.refreshWidgets();
      onSaved?.(output);
      tell?.();
      await queries.invalidateQueries();
    },
  });
}
