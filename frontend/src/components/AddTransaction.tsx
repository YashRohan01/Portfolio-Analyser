import { Plus } from "lucide-react";
import { useState } from "react";
import { AssetForm } from "./AssetForm";
import type { PickedFund } from "./FundPicker";
import { StockForm } from "./StockForm";
import type { PickedStock } from "./StockPicker";
import { TransactionForm } from "./TransactionForm";
import { Button } from "./ui";

type Kind = "fund" | "stock" | "asset";
type Props = {
  /** What the form opens on. */
  start?: Kind;
  /** On the page of one holding, the form is only about that holding. */
  fund?: PickedFund;
  stock?: PickedStock;
};

/** Keeps "is the form open" to itself, so opening it does not redraw the graphs on the page. */
export function AddTransaction({ start = "fund", fund, stock }: Props) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>(stock ? "stock" : start);
  const close = () => setOpen(false);
  const choice = !fund && !stock && (
    <div className="segments" role="group" aria-label="Investment">
      <button type="button" aria-pressed={kind === "fund"} onClick={() => setKind("fund")}>
        Mutual fund
      </button>
      <button type="button" aria-pressed={kind === "stock"} onClick={() => setKind("stock")}>
        Stock or ETF
      </button>
      <button type="button" aria-pressed={kind === "asset"} onClick={() => setKind("asset")}>
        Other assets
      </button>
    </div>
  );
  return (
    <>
      <Button kind="primary" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        {start === "asset" ? "Add asset" : "Add transaction"}
      </Button>
      {open && kind === "fund" && <TransactionForm fund={fund} onClose={close} top={choice} />}
      {open && kind === "stock" && <StockForm stock={stock} onClose={close} top={choice} />}
      {open && kind === "asset" && <AssetForm onClose={close} top={choice} />}
    </>
  );
}
