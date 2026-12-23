import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApp, phone } from "../app/phone";
import { toast } from "./toasts";

/** A change to the portfolio. Every number on screen may depend on it, so everything is reloaded. */
export function useSave<Input, Output>(
  save: (input: Input) => Promise<Output>,
  onSaved?: (output: Output) => void,
  /** Shown for a few seconds once it is saved. */
  message?: string | ((input: Input) => string),
) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: async (output, input) => {
      if (message) toast(typeof message === "string" ? message : message(input));
      if (isApp) void phone.refreshWidgets();
      onSaved?.(output);
      await queries.invalidateQueries();
    },
  });
}
