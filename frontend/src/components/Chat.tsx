import { useMutation, useQuery } from "@tanstack/react-query";
import { MessageCircle, Mic, SendHorizontal, Square } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { type ChatAnswer, chatApi, type Part } from "../api/chat";
import { type VoiceSettings, voiceApi } from "../api/voice";
import { AskKosh, type Spot, useAskKosh } from "../lib/askKosh";
import { canRecord, type Recording, record } from "../lib/recorder";
import { useWait, voiceTurn, waitText } from "../lib/turn";
import { ChatPart } from "./ChatParts";
import { microphoneError, SpeakDialog } from "./SpeakDialog";
import { Button, Dialog, ErrorNote } from "./ui";

const EXAMPLES = [
  "Increase all my mutual fund SIPs by 500 rupees",
  "From my Kotak credit card I paid 450 to Swiggy and 200 to Uber",
  "Rent is 22,000 from now on",
  "Always put Anthropic under subscriptions",
];
/** So that "make it 700" is understood. */
const REMEMBERED = 3;

type Message = { id: number; text: string; answer?: ChatAnswer; /** What was saved, by the place of its part. */ done: Record<number, string> };

/** Opens the chat from any page. Nothing where there is no chat, such as on a server without a model. */
export function ChatButton() {
  const kosh = useAskKosh();
  if (!kosh) return null;
  return (
    <button type="button" className="icon-button chat-button" aria-label="Ask Kosh" title="Ask Kosh to do something" onClick={kosh.open}>
      <MessageCircle size={18} aria-hidden />
    </button>
  );
}

const NEW: Part["type"][] = ["MONEY", "TRANSACTIONS", "INVESTMENT"];

/** On the page of one holding, what was said without a name is about that one. */
const aboutThePage = (part: Part, { fund, stock }: Spot): Part => {
  if (part.type !== "INVESTMENT" || part.draft.fund || part.draft.stock || part.draft.name) return part;
  if (fund) return { ...part, draft: { ...part.draft, kind: "FUND", fund } };
  return stock ? { ...part, draft: { ...part.draft, kind: "STOCK", stock } } : part;
};

type HostProps = {
  children?: ReactNode;
  /** Listens at once, such as for a widget. */
  first?: Spot;
  /** Instead of going to a page of Kosh. */
  onLeave?: () => void;
};

/**
 * The one chat of Kosh, for every microphone and the button at the top. Keeps what was said while the app is open, also
 * when the chat is closed or the page changes.
 */
export function ChatHost({ children, first, onLeave }: HostProps) {
  const voice = useQuery({ queryKey: ["voice"], queryFn: voiceApi.settings, staleTime: Number.POSITIVE_INFINITY });
  const [isOpen, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [listening, setListening] = useState(!!first);
  const spot = useRef<Spot | undefined>(first);
  /** The message whose form opened by itself. Once that is saved, all is closed. */
  const [started, setStarted] = useState<number>();
  const sipId = useMatch("/sips/:id")?.params.id;
  const isOn = !!voice.data?.enabled;
  const kosh = useMemo(
    () =>
      isOn
        ? {
            open: () => setOpen(true),
            listen: (from: Spot) => {
              spot.current = from;
              setListening(true);
            },
          }
        : null,
    [isOn],
  );
  const close = () => {
    setListening(false);
    setOpen(false);
    setStarted(undefined);
    const { onDone } = spot.current ?? {};
    spot.current = undefined;
    onDone?.();
  };
  const show = useCallback(
    (answer: ChatAnswer) => {
      const id = (messages.at(-1)?.id ?? 0) + 1;
      const parts = answer.parts.map((part) => aboutThePage(part, spot.current!));
      setMessages([...messages, { id, text: answer.transcript, answer: { ...answer, parts }, done: {} }]);
      if (parts.length === 1 && NEW.includes(parts[0].type)) setStarted(id);
      setListening(false);
      setOpen(true);
    },
    [messages],
  );
  return (
    <AskKosh value={kosh}>
      {children}
      {listening && voice.data && spot.current && (
        <SpeakDialog
          spot={{
            ...spot.current,
            onType: () => {
              const { onType } = spot.current!;
              spot.current = undefined;
              setListening(false);
              onType();
            },
          }}
          sipId={sipId}
          settings={voice.data}
          onAnswer={show}
          onClose={close}
        />
      )}
      {isOpen && voice.data && (
        <Chat settings={voice.data} messages={messages} started={started} onChange={setMessages} onLeave={onLeave} onClose={close} />
      )}
    </AskKosh>
  );
}

type Props = {
  settings: VoiceSettings;
  messages: Message[];
  started?: number;
  onChange: (change: (messages: Message[]) => Message[]) => void;
  onLeave?: () => void;
  onClose: () => void;
};

function Chat({ settings, messages, started, onChange, onLeave, onClose }: Props) {
  const navigate = useNavigate();
  // What "this SIP" means
  const sipId = useMatch("/sips/:id")?.params.id;
  const accountId = useMatch("/accounts/:id")?.params.id;
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const ask = useMutation({
    mutationFn: (said: string | Blob) => {
      const earlier = messages.slice(-REMEMBERED).map((item) => item.text.slice(0, 1000));
      const page = { sip_id: sipId, account_id: accountId };
      return typeof said === "string" ? chatApi.write(said, earlier, page) : chatApi.speak(said, earlier, page);
    },
    onSuccess: (answer) => {
      setText("");
      onChange((all) => [...all, { id: (all.at(-1)?.id ?? 0) + 1, text: answer.transcript, answer, done: {} }]);
    },
    onError: (problem) => voiceTurn.refused(problem),
  });
  const waiting = ask.isPending ? (typeof ask.variables === "string" ? ask.variables : "What you said") : null;
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  const count = messages.length;
  useEffect(() => {
    // The newest message at the top, with its answer below it
    if (count || waiting) log.current?.lastElementChild?.scrollIntoView?.({ block: "start" });
  }, [count, waiting]);

  const send = () => {
    const said = text.trim();
    if (said && !ask.isPending) ask.mutate(said);
  };
  return (
    <Dialog title="Ask Kosh" onClose={onClose} side>
      <div className="chat">
        <div ref={log} className="chat-log" role="log" aria-label="Conversation">
          {!count && !waiting && (
            <div className="chat-start">
              <p>Say what you want to change. You see the old and the new before anything is saved.</p>
              <ul>
                {EXAMPLES.map((example) => (
                  <li key={example}>
                    <button
                      type="button"
                      className="chat-example"
                      onClick={() => {
                        setText(example);
                        input.current?.focus();
                      }}
                    >
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {messages.map((message) => (
            <article key={message.id} className="chat-turn">
              <p className="chat-said">{message.text}</p>
              {message.answer?.parts.map((part, place) => (
                <ChatPart
                  key={place}
                  part={part}
                  requestId={message.answer!.request_id}
                  start={message.id === started}
                  done={message.done[place]}
                  onDone={(said) => {
                    onChange((all) => all.map((item) => (item.id === message.id ? { ...item, done: { ...item.done, [place]: said } } : item)));
                    if (message.id === started) onClose();
                  }}
                  onOpen={(to) => {
                    if (onLeave) return onLeave();
                    onClose();
                    navigate(to);
                  }}
                />
              ))}
            </article>
          ))}
          {waiting && (
            <article className="chat-turn">
              <p className="chat-said">{waiting}</p>
              <p className="chat-text" role="status">
                Working it out…
              </p>
            </article>
          )}
        </div>
        <form
          className="chat-foot"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <ErrorNote error={ask.error} />
          <label className="field-label" htmlFor="chat-text">
            Your message
          </label>
          <div className="chat-write">
            <textarea
              id="chat-text"
              ref={input}
              rows={2}
              maxLength={1000}
              placeholder="e.g. Pause my Axis SIP"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                send();
              }}
            />
            {canRecord() && <SpeakButton maxSeconds={settings.investment_seconds} busy={ask.isPending} onSaid={(audio) => ask.mutate(audio)} />}
            <Button type="submit" kind="primary" className="chat-send" aria-label="Send" disabled={!text.trim() || ask.isPending}>
              <SendHorizontal size={18} aria-hidden />
            </Button>
          </div>
          <p className="hint">
            Your words and the names of your accounts go to {settings.sent_to.join(" or ")} to be understood. Your balances and holdings don't.
          </p>
        </form>
      </div>
    </Dialog>
  );
}

/** Press to start, press again to send. */
function SpeakButton({ maxSeconds, busy, onSaid }: { maxSeconds: number; busy: boolean; onSaid: (audio: Blob) => void }) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [error, setError] = useState<unknown>(null);
  const wait = useWait(voiceTurn);
  const now = useRef<Recording | null>(null);
  useEffect(() => () => now.current?.cancel(), []);

  const stop = async () => {
    const current = now.current;
    if (!current) return;
    now.current = null;
    setRecording(null);
    voiceTurn.used();
    onSaid(await current.stop());
  };
  const last = useRef(stop);
  last.current = stop;
  useEffect(() => {
    if (!recording) return;
    const timer = setTimeout(() => void last.current(), maxSeconds * 1000);
    return () => clearTimeout(timer);
  }, [recording, maxSeconds]);

  const start = async () => {
    setError(null);
    try {
      now.current = await record(maxSeconds);
      setRecording(now.current);
    } catch (problem) {
      setError(microphoneError(problem));
    }
  };
  const label = recording ? "Stop and send" : wait ? `Speak. ${waitText(wait)}` : "Speak";
  return (
    <>
      <Button
        className={recording ? "chat-mic is-listening" : "chat-mic"}
        aria-label={label}
        title={label}
        disabled={busy || (!recording && wait > 0)}
        onClick={() => void (recording ? stop() : start())}
      >
        {recording ? <Square size={16} aria-hidden /> : <Mic size={18} aria-hidden />}
      </Button>
      <span className="visually-hidden" role="status">
        {recording && "Listening"}
      </span>
      <ErrorNote error={error} />
    </>
  );
}
