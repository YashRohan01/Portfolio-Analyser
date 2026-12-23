import type { Id } from "../api/client";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeftRight, Mic, Plus } from "lucide-react";
import { useState } from "react";
import type { EntryKind } from "../api/entries";
import { type VoiceDraft, voiceApi } from "../api/voice";
import { canRecord } from "../lib/recorder";
import { MoneyForm } from "./MoneyForm";
import { SpeakDialog } from "./SpeakDialog";
import { Button } from "./ui";

const BUTTONS = [
  { kind: "EXPENSE", label: "Add expense", speak: "Speak an expense", icon: Plus },
  { kind: "INCOME", label: "Add income", speak: "Speak income", icon: ArrowDownLeft },
  { kind: "TRANSFER", label: "Transfer", speak: "Speak a transfer", icon: ArrowLeftRight },
] as const;

type Open = { how: "TYPE" | "SPEAK"; kind: EntryKind; spoken?: VoiceDraft };

/** The three ways to add a transaction, typed or spoken. On the page of one account it starts on that account. */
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
      {BUTTONS.map(({ kind, label, speak, icon: Icon }) => {
        const look = kind === "EXPENSE" ? "primary" : "plain";
        return (
          <span key={kind} className={accountId ? "button-pair of-account" : "button-pair"}>
            <Button kind={look} onClick={() => setOpen({ how: "TYPE", kind })}>
              <Icon size={16} aria-hidden />
              {label}
            </Button>
            {canSpeak && (
              <Button kind={look} aria-label={speak} title={speak} onClick={() => setOpen({ how: "SPEAK", kind })}>
                <Mic size={16} aria-hidden />
              </Button>
            )}
          </span>
        );
      })}
      {open?.how === "TYPE" && <MoneyForm start={{ kind: open.kind, account_id: accountId }} spoken={open.spoken} onClose={close} />}
      {open?.how === "SPEAK" && voice.data && (
        <SpeakDialog
          kind={open.kind}
          accountId={accountId}
          maxSeconds={voice.data.max_seconds}
          sentTo={voice.data.sent_to}
          onFilled={(spoken) => setOpen({ how: "TYPE", kind: open.kind, spoken })}
          onType={() => setOpen({ how: "TYPE", kind: open.kind })}
          onClose={close}
        />
      )}
    </>
  );
}
