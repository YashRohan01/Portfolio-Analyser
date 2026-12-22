import { Plus } from "lucide-react";
import { useState } from "react";
import type { PickedFund } from "./FundPicker";
import { TransactionForm } from "./TransactionForm";
import { Button } from "./ui";

/** Keeps "is the form open" to itself, so opening it does not redraw the graphs on the page. */
export function AddTransaction({ fund }: { fund?: PickedFund }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind="primary" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Add transaction
      </Button>
      {open && <TransactionForm fund={fund} onClose={() => setOpen(false)} />}
    </>
  );
}
