import { useQuery } from "@tanstack/react-query";
import { Mic } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../api/client";
import { type InvestmentDraft, type VoiceDraft, voiceApi } from "../api/voice";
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

/** The microphone button, what it opens, and the form that is filled in from what was said. Hidden without voice. */
export function Speak({ about: usual, look = "primary", accountId, fund, stock, onType, onDone }: Props) {
  const [listening, setListening] = useState(false);
  const [typing, setTyping] = useState(false);
  const [money, setMoney] = useState<VoiceDraft | null>(null);
  const [investment, setInvestment] = useState<InvestmentDraft | null>(null);
  const navigate = useNavigate();
  const voice = useQuery({ queryKey: ["voice"], queryFn: voiceApi.settings, staleTime: Number.POSITIVE_INFINITY });
  if (!voice.data?.enabled || !canRecord()) return null;

  const close = () => {
    setListening(false);
    setTyping(false);
    setMoney(null);
    setInvestment(null);
    onDone?.();
  };
  const tellInvestment = (draft: InvestmentDraft) => {
    setListening(false);
    const isUnnamed = !draft.fund && !draft.stock;
    if (isUnnamed && fund) setInvestment({ ...draft, kind: "FUND", fund });
    else if (isUnnamed && stock) setInvestment({ ...draft, kind: "STOCK", stock });
    else setInvestment(draft);
  };
  const label = usual === "MONEY" ? "Speak a transaction" : "Speak a SIP, purchase or sale";
  return (
    <>
      <Button kind={look} aria-label={label} title={label} onClick={() => setListening(true)}>
        <Mic size={16} aria-hidden />
      </Button>
      {listening && (
        <SpeakDialog
          about={usual}
          accountId={accountId}
          settings={voice.data}
          onMoney={(draft) => {
            setListening(false);
            setMoney(draft);
          }}
          onInvestment={tellInvestment}
          onType={(about) => {
            setListening(false);
            if (about === usual) onType();
            else if (about === "MONEY") setTyping(true);
            else setInvestment(NOTHING_SAID);
          }}
          onClose={close}
        />
      )}
      {(money || typing) && <MoneyForm start={{ account_id: accountId }} spoken={money ?? undefined} onClose={close} />}
      {investment &&
        (investment.sip || investment === NOTHING_SAID ? (
          <SipForm spoken={investment.sip ? investment : undefined} onClose={close} onCreated={(sip) => navigate(`/sips/${sip.id}`)} />
        ) : (
          <TradesForm spoken={investment} onClose={close} />
        ))}
    </>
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
