import { Plus } from "lucide-react";
import { useState } from "react";
import type { Id } from "../api/client";
import { MoneyForm } from "./MoneyForm";
import { Speak } from "./Speak";
import { Button } from "./ui";

/** Adds an expense, income or a transfer, typed or spoken. On the page of one account it starts on that account. */
export function AddMoney({ accountId, onDone }: { accountId?: Id; /** Called when the form is closed. */ onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    onDone?.();
  };
  return (
    <>
      <span className={accountId ? "button-pair of-page" : "button-pair"}>
        <Button kind="primary" onClick={() => setOpen(true)}>
          <Plus size={16} aria-hidden />
          Add transaction
        </Button>
        <Speak about="MONEY" accountId={accountId} onType={() => setOpen(true)} onDone={onDone} />
      </span>
      {open && <MoneyForm start={{ account_id: accountId }} onClose={close} />}
    </>
  );
}
