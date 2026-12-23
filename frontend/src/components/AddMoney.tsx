import { useQuery } from "@tanstack/react-query";
import { Mic, Plus } from "lucide-react";
import { useState } from "react";
import type { Id } from "../api/client";
import { type VoiceDraft, voiceApi } from "../api/voice";
import { canRecord } from "../lib/recorder";
import { MoneyForm } from "./MoneyForm";
import { SpeakDialog } from "./SpeakDialog";
import { Button } from "./ui";

type Open = { how: "TYPE" | "SPEAK"; spoken?: VoiceDraft };

/** Adds an expense, income or a transfer, typed or spoken. On the page of one account it starts on that account. */
export function AddMoney({ accountId, onDone }: { accountId?: Id; /** Called when the form is closed. */ onDone?: () => void }) {
  const [open, setOpen] = useState<Open | null>(null);
  const voice = useQuery({ queryKey: ["voice"], queryFn: voiceApi.settings, staleTime: Number.POSITIVE_INFINITY });
  const canSpeak = !!voice.data?.enabled && canRecord();
  const close = () => {
    setOpen(null);
    onDone?.();
  };
  return (
    <>
      <span className={accountId ? "button-pair of-account" : "button-pair"}>
        <Button kind="primary" onClick={() => setOpen({ how: "TYPE" })}>
          <Plus size={16} aria-hidden />
          Add transaction
        </Button>
        {canSpeak && (
          <Button kind="primary" aria-label="Speak a transaction" title="Speak a transaction" onClick={() => setOpen({ how: "SPEAK" })}>
            <Mic size={16} aria-hidden />
          </Button>
        )}
      </span>
      {open?.how === "TYPE" && <MoneyForm start={{ account_id: accountId }} spoken={open.spoken} onClose={close} />}
      {open?.how === "SPEAK" && voice.data && (
        <SpeakDialog
          accountId={accountId}
          maxSeconds={voice.data.max_seconds}
          sentTo={voice.data.sent_to}
          onFilled={(spoken) => setOpen({ how: "TYPE", spoken })}
          onType={() => setOpen({ how: "TYPE" })}
          onClose={close}
        />
      )}
    </>
  );
}
