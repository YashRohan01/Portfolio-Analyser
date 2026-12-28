import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Dialog, ErrorNote, Loading } from "./ui";

type Props<Data> = {
  title: string;
  /** The name of the data, shared with the page that shows it. */
  of: unknown[];
  load: () => Promise<Data>;
  onClose: () => void;
  children: (data: Data) => ReactNode;
};

/** Fetches what a form needs, for a list that knows only part of it. The dialog is there at once. */
export function LoadFirst<Data>({ title, of, load, onClose, children }: Props<Data>) {
  const found = useQuery({ queryKey: of, queryFn: load, refetchOnMount: "always" });
  // A form keeps what it starts with, so an older copy won't do
  if (found.data && found.isFetchedAfterMount) return children(found.data);
  return (
    <Dialog title={title} onClose={onClose}>
      {found.error ? <ErrorNote error={found.error} /> : <Loading what="the details" />}
    </Dialog>
  );
}
