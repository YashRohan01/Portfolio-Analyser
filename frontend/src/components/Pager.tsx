import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { PAGE, type Paged, type PageFilter } from "../api/client";
import { useKept } from "../lib/place";
import { useSampleTotal } from "./Skeleton";
import { Button } from "./ui";

type Props = { offset: number; size?: number; total: number; onChange: (offset: number) => void };

export function Pager({ offset, size = PAGE, total: known, onChange }: Props) {
  const sample = useSampleTotal();
  const total = known || sample;
  if (total <= size) return null;
  return (
    <nav className="actions pager" aria-label="Pages">
      <Button
        disabled={offset === 0}
        title={offset === 0 ? "This is the first page" : undefined}
        onClick={() => onChange(Math.max(0, offset - size))}
      >
        Previous
      </Button>
      <Button
        disabled={offset + size >= total}
        title={offset + size >= total ? "This is the last page" : undefined}
        onClick={() => onChange(offset + size)}
      >
        Next
      </Button>
      <span className="hint" aria-live="polite">
        {offset + 1} to {Math.min(offset + size, total)} of {total}
      </span>
    </nav>
  );
}

type Options = { enabled?: boolean; staleTime?: number; retry?: boolean; size?: number };

/** A list that is fetched page by page. A new key, such as another filter, starts at the first page again. */
export function usePages<Data extends Paged<unknown>>(key: unknown[], load: (page: PageFilter) => Promise<Data>, { size = PAGE, ...options }: Options = {}) {
  const id = JSON.stringify(key);
  const [place, setPlace] = useKept(`page ${JSON.stringify(key[0])}`, { id, offset: 0 });
  const offset = place.id === id ? place.offset : 0;
  const { data, error, isPending, isFetching } = useQuery({
    queryKey: [...key, "page", offset],
    queryFn: () => load({ limit: size, offset }),
    placeholderData: keepPreviousData,
    ...options,
  });
  const total = data?.total;
  useEffect(() => {
    // The last row of the last page was deleted
    if (total !== undefined && offset > 0 && offset >= total) setPlace({ id, offset: Math.max(0, Math.ceil(total / size) - 1) * size });
  }, [id, offset, total, size]);
  return {
    data,
    error,
    isPending,
    isFetching,
    offset,
    pager: <Pager offset={offset} size={size} total={total ?? 0} onChange={(next) => setPlace({ id, offset: next })} />,
  };
}
