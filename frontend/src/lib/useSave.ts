import { useMutation, useQueryClient } from "@tanstack/react-query";

/** A change to the portfolio. Every number on screen may depend on it, so everything is reloaded. */
export function useSave<Input, Output>(save: (input: Input) => Promise<Output>, onSaved?: (output: Output) => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: async (output) => {
      onSaved?.(output);
      await queries.invalidateQueries();
    },
  });
}
