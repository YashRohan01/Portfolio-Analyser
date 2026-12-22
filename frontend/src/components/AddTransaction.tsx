import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AssetForm } from "./AssetForm";
import type { PickedFund } from "./FundPicker";
import { Segments } from "./Segments";
import { SipForm, type SipStart } from "./SipForm";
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

const KINDS = [
  { value: "fund", label: "Mutual fund" },
  { value: "stock", label: "Stock or ETF" },
  { value: "asset", label: "Other assets" },
] as const;

/** Keeps "is the form open" to itself, so opening it does not redraw the graphs on the page. */
export function AddTransaction({ start = "fund", fund, stock }: Props) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>(stock ? "stock" : start);
  const [sip, setSip] = useState<SipStart | null>(null);
  const navigate = useNavigate();
  const close = () => {
    setOpen(false);
    setSip(null);
  };
  const choice = !fund && !stock && <Segments label="Investment" options={KINDS} value={kind} onChange={setKind} />;
  return (
    <>
      <Button kind="primary" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        {start === "asset" ? "Add asset" : "Add transaction"}
      </Button>
      {open && kind === "fund" && !sip && <TransactionForm fund={fund} onClose={close} top={choice} onRecurring={setSip} />}
      {open && kind === "stock" && !sip && <StockForm stock={stock} onClose={close} top={choice} onRecurring={setSip} />}
      {open && kind === "asset" && <AssetForm onClose={close} top={choice} />}
      {sip && <SipForm start={sip} onClose={close} onCreated={(created) => navigate(`/sips/${created.id}`)} />}
    </>
  );
}
