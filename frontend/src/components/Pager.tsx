import { Button } from "./ui";

type Props = { offset: number; size: number; total: number; onChange: (offset: number) => void };

export function Pager({ offset, size, total, onChange }: Props) {
  if (total <= size) return null;
  return (
    <div className="actions">
      <Button disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - size))}>
        Newer
      </Button>
      <Button disabled={offset + size >= total} onClick={() => onChange(offset + size)}>
        Older
      </Button>
    </div>
  );
}
