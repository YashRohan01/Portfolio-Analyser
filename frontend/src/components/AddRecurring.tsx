import { Repeat } from "lucide-react";
import { useState } from "react";
import { RecurringForm } from "./RecurringForm";
import { Button } from "./ui";

type Props = {
  look?: "primary" | "plain";
  /** Called when the form is closed. */
  onDone?: () => void;
};

export function AddRecurring({ look = "primary", onDone }: Props) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    onDone?.();
  };
  return (
    <>
      <Button kind={look} onClick={() => setOpen(true)}>
        <Repeat size={16} aria-hidden />
        Add recurring payment
      </Button>
      {open && <RecurringForm onClose={close} />}
    </>
  );
}
