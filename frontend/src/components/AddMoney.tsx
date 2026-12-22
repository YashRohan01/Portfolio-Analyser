import { ArrowDownLeft, ArrowLeftRight, Plus } from "lucide-react";
import { useState } from "react";
import { MoneyForm, type MoneyStart } from "./MoneyForm";
import { Button } from "./ui";

const BUTTONS = [
  { kind: "EXPENSE", label: "Add expense", icon: Plus },
  { kind: "INCOME", label: "Add income", icon: ArrowDownLeft },
  { kind: "TRANSFER", label: "Transfer", icon: ArrowLeftRight },
] as const;

/** The three ways to add a transaction. On the page of one account the form starts on that account. */
export function AddMoney({ accountId }: { accountId?: number }) {
  const [start, setStart] = useState<MoneyStart | null>(null);
  return (
    <>
      {BUTTONS.map(({ kind, label, icon: Icon }) => (
        <Button key={kind} kind={kind === "EXPENSE" ? "primary" : "plain"} onClick={() => setStart({ kind, account_id: accountId })}>
          <Icon size={16} aria-hidden />
          {label}
        </Button>
      ))}
      {start && <MoneyForm start={start} onClose={() => setStart(null)} />}
    </>
  );
}
