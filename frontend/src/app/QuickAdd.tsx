import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError, refreshSession } from "../api/client";
import type { EntryKind } from "../api/entries";
import { type VoiceDraft, voiceApi } from "../api/voice";
import { MoneyForm } from "../components/MoneyForm";
import { SpeakDialog } from "../components/SpeakDialog";
import { Button, Dialog, ErrorNote } from "../components/ui";
import { lastToast } from "../lib/toasts";
import { phone } from "./phone";

type VoiceSettings = Awaited<ReturnType<typeof voiceApi.settings>>;
const KEY = "kosh.voice";

/** From the last time, so the microphone is on before the server has answered. */
function rememberedSettings(): VoiceSettings | undefined {
  const saved = localStorage.getItem(KEY);
  return saved ? JSON.parse(saved) : undefined;
}

async function voiceSettings() {
  const settings = await voiceApi.settings();
  localStorage.setItem(KEY, JSON.stringify(settings));
  return settings;
}

const close = () => void phone.closeSheet({ message: lastToast() });

/** Opened by a widget, over the home screen: listens or shows the form, saves, and is gone. */
export function QuickAdd({ kind, speak }: { kind: EntryKind; speak: boolean }) {
  const [types, setTypes] = useState(!speak);
  const [spoken, setSpoken] = useState<VoiceDraft>();
  const login = useQuery({ queryKey: ["login"], queryFn: refreshSession, retry: false, staleTime: Number.POSITIVE_INFINITY });
  const voice = useQuery({ queryKey: ["voice"], queryFn: voiceSettings, initialData: rememberedSettings, enabled: speak });

  useEffect(() => {
    document.documentElement.classList.add("over-home");
    return () => document.documentElement.classList.remove("over-home");
  }, []);

  if (login.data === false)
    return (
      <Dialog title="Log in first" onClose={close} narrow>
        <p>Open Kosh and log in. After that, this button works.</p>
        <div className="actions">
          <Button kind="primary" onClick={() => void phone.closeSheet({ open_app: true })}>
            Open Kosh
          </Button>
        </div>
      </Dialog>
    );
  const problem = login.error ?? (speak ? voice.error : null);
  if (problem)
    return (
      <Dialog title="Add transaction" onClose={close} narrow>
        <ErrorNote error={problem instanceof ApiError ? problem : new ApiError(0, "Kosh can't open this yet. Try again in a moment.")} />
        <div className="actions">
          <Button
            kind="primary"
            onClick={() => {
              if (login.error) void login.refetch();
              if (voice.error) void voice.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </Dialog>
    );
  if (types || voice.data?.enabled === false) return <MoneyForm start={{ kind }} spoken={spoken} onClose={close} />;
  if (!voice.data) return null; // only the first time, for a moment
  return (
    <SpeakDialog
      maxSeconds={voice.data.max_seconds}
      sentTo={voice.data.sent_to}
      onFilled={(draft) => {
        setSpoken(draft);
        setTypes(true);
      }}
      onType={() => setTypes(true)}
      onClose={close}
    />
  );
}
