import { useQuery } from "@tanstack/react-query";
import { Mic } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../api/client";
import { type InvestmentDraft, type VoiceDraft, type VoiceSettings, voiceApi } from "../api/voice";
import { canRecord } from "../lib/recorder";
import type { PickedFund } from "./FundPicker";
import { MoneyForm } from "./MoneyForm";
import { SipForm } from "./SipForm";
import { type About, SpeakDialog } from "./SpeakDialog";
import type { PickedStock } from "./StockPicker";
import { TradesForm } from "./TradesForm";
import { Button } from "./ui";

type Props = {
  /** What it is most likely about. The other one can be picked while speaking. */
  about: About;
  look?: "primary" | "plain";
  accountId?: Id;
  /** On the page of one holding, for when no name was heard. */
  fund?: PickedFund;
  stock?: PickedStock;
  /** The form to type in instead. */
  onType: () => void;
  /** Called when everything is closed. */
  onDone?: () => void;
};

/** The microphone button and what it opens. Hidden without voice. */
export function Speak({ look = "primary", onDone, ...told }: Props) {
  const [isOpen, setOpen] = useState(false);
  const navigate = useNavigate();
  const voice = useQuery({ queryKey: ["voice"], queryFn: voiceApi.settings, staleTime: Number.POSITIVE_INFINITY });
  if (!voice.data?.enabled || !canRecord()) return null;
  const close = () => {
    setOpen(false);
    onDone?.();
  };
  const label = told.about === "MONEY" ? "Speak a transaction" : "Speak a SIP, purchase or sale";
  return (
    <>
      <Button kind={look} aria-label={label} title={label} onClick={() => setOpen(true)}>
        <Mic size={16} aria-hidden />
      </Button>
      {isOpen && (
        <Listen
          {...told}
          settings={voice.data}
          onType={() => {
            setOpen(false);
            told.onType();
          }}
          onSip={(id) => navigate(`/sips/${id}`)}
          onDone={close}
        />
      )}
    </>
  );
}

type ListenProps = Omit<Props, "look" | "onDone"> & { settings: VoiceSettings; onSip?: (id: Id) => void; onDone: () => void };

/** Listens, and then shows the form that is filled in from what was said. */
export function Listen({ about: usual, settings, accountId, fund, stock, onType, onSip, onDone }: ListenProps) {
  const [typing, setTyping] = useState(false);
  const [money, setMoney] = useState<VoiceDraft | null>(null);
  const [investment, setInvestment] = useState<InvestmentDraft | null>(null);
  const tellInvestment = (draft: InvestmentDraft) => {
    const isUnnamed = !draft.fund && !draft.stock;
    if (isUnnamed && fund) setInvestment({ ...draft, kind: "FUND", fund });
    else if (isUnnamed && stock) setInvestment({ ...draft, kind: "STOCK", stock });
    else setInvestment(draft);
  };
  if (money || typing) return <MoneyForm start={{ account_id: accountId }} spoken={money ?? undefined} onClose={onDone} />;
  if (investment?.sip || investment === NOTHING_SAID)
    return <SipForm spoken={investment.sip ? investment : undefined} onClose={onDone} onCreated={(sip) => onSip?.(sip.id)} />;
  if (investment) return <TradesForm spoken={investment} onClose={onDone} />;
  return (
    <SpeakDialog
      about={usual}
      accountId={accountId}
      settings={settings}
      onMoney={setMoney}
      onInvestment={tellInvestment}
      onType={(about) => {
        if (about === usual) onType();
        else if (about === "MONEY") setTyping(true);
        else setInvestment(NOTHING_SAID);
      }}
      onClose={onDone}
    />
  );
}

/** Stands for a form that is opened empty. */
const NOTHING_SAID: InvestmentDraft = {
  request_id: "",
  transcript: "",
  kind: "FUND",
  name: null,
  fund: null,
  stock: null,
  sip: null,
  changes: [],
  trades: [],
  account_id: null,
  notes: [],
};
