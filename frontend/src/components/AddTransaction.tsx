import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AssetForm } from "./AssetForm";
import type { PickedFund } from "./FundPicker";
import { Segments } from "./Segments";
import { SipForm, type SipStart } from "./SipForm";
import { Speak } from "./Speak";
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
  /** The type of asset the form opens on, by its key. */
  assetType?: string;
  look?: "primary" | "plain";
  label?: string;
  /** Called when the form is closed. */
  onDone?: () => void;
};

const KINDS = [
  { value: "fund", label: "Mutual fund" },
  { value: "stock", label: "Stock or ETF" },
  { value: "asset", label: "Other assets" },
] as const;

/** Keeps "is the form open" to itself, so opening it does not redraw the graphs on the page. */
export function AddTransaction({ start = "fund", fund, stock, assetType, look = "primary", label, onDone }: Props) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>(stock ? "stock" : start);
  const [draft, setDraft] = useState<SipStart | null>(null);
  const [recurring, setRecurring] = useState(false);
  const navigate = useNavigate();
  const close = () => {
    setOpen(false);
    setDraft(null);
    setRecurring(false);
    onDone?.();
  };
  const toSip = (filled: SipStart) => {
    setDraft(filled);
    setRecurring(true);
  };
  const pick = (next: Kind) => {
    setKind(next);
    setDraft(null); // it was about something else
  };
  const choice = !fund && !stock && <Segments label="Investment" options={KINDS} value={kind} onChange={pick} />;
  return (
    <>
      <span className={fund || stock || start === "asset" ? "button-pair of-page" : "button-pair"}>
        <Button kind={look} onClick={() => setOpen(true)}>
          <Plus size={16} aria-hidden />
          {label ?? (start === "asset" ? "Add asset" : "Add transaction")}
        </Button>
        {start !== "asset" && (
          <Speak about="INVESTMENT" look={look} fund={fund} stock={stock} onType={() => setOpen(true)} onDone={onDone} />
        )}
      </span>
      {open && kind === "fund" && !recurring && (
        <TransactionForm fund={fund} onClose={close} top={choice} draft={draft} onRecurring={toSip} />
      )}
      {open && kind === "stock" && !recurring && <StockForm stock={stock} onClose={close} top={choice} draft={draft} onRecurring={toSip} />}
      {open && kind === "asset" && <AssetForm type={assetType} onClose={close} top={choice} />}
      {open && recurring && (
        <SipForm
          start={draft!}
          onUndo={() => setRecurring(false)}
          onClose={close}
          onCreated={(created) => navigate(`/sips/${created.id}`)}
        />
      )}
    </>
  );
}
