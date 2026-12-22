import { useState } from "react";
import { Button } from "./ui";

type Props = { onEdit: () => void; onDelete: () => void; busy: boolean };

/** Edit and Delete for one row. Delete asks once more, in place. */
export function RowActions({ onEdit, onDelete, busy }: Props) {
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <>
        <Button kind="danger" onClick={onDelete} disabled={busy}>
          Delete
        </Button>
        <Button kind="quiet" onClick={() => setConfirming(false)}>
          Keep
        </Button>
      </>
    );
  }
  return (
    <>
      <Button kind="quiet" onClick={onEdit}>
        Edit
      </Button>
      <Button kind="quiet" onClick={() => setConfirming(true)}>
        Delete
      </Button>
    </>
  );
}
