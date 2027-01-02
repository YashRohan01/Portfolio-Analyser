import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Id, ApiError } from "../api/client";
import { isApp } from "../app/phone";
import { type InvestmentDraft, type VoiceDraft, type VoiceSettings, voiceApi } from "../api/voice";
import { type Recording, record } from "../lib/recorder";
import { useWait, voiceTurn, waitText } from "../lib/turn";
import { Segments } from "./Segments";
import { Button, Dialog, ErrorNote } from "./ui";

export type About = "MONEY" | "INVESTMENT";

const ABOUT = [
  { value: "MONEY", label: "Money" },
  { value: "INVESTMENT", label: "Investments" },
] as const;

/** The words decide what it is: an expense, income or a transfer, or a SIP, purchases or sales. */
const EXAMPLES: Record<About, string[]> = {
  MONEY: ["Paid 450 to Swiggy from HDFC yesterday", "Got 52,000 salary into HDFC today", "Moved 5,000 from HDFC to cash"],
  INVESTMENT: [
    "SIP of 5,000 in Parag Parikh Flexi Cap direct on the 17th of every month from January 2021 to December 2025. I skipped " +
      "March 2022, and rather than on 17th June 2023 I invested 1.5 times that on 5th July",
    "On 25th April 2026 I sold 22,000 worth of it",
    "Bought 10 shares of Infosys on 3rd March 2025",
  ],
};

type Props = {
  /** What it starts on. */
  about: About;
  accountId?: Id;
  settings: VoiceSettings;
  onMoney: (draft: VoiceDraft) => void;
  onInvestment: (draft: InvestmentDraft) => void;
  onType: (about: About) => void;
  onClose: () => void;
};

type Stage = "STARTING" | "LISTENING" | "WORKING" | "STOPPED";

/** Listens, then hands over the form filled in from what was said. */
export function SpeakDialog({ about: first, accountId, settings, onMoney, onInvestment, onType, onClose }: Props) {
  const [about, setAbout] = useState(first);
  const maxSeconds = about === "MONEY" ? settings.max_seconds : settings.investment_seconds;
  const [stage, setStage] = useState<Stage>("STARTING");
  const [error, setError] = useState<unknown>(null);
  const [left, setLeft] = useState(maxSeconds);
  const recording = useRef<Recording | null>(null);
  const isOpen = useRef(true);
  const wait = useWait(voiceTurn);
  const isReady = wait === 0;

  const fail = useCallback((problem: unknown) => {
    if (!isOpen.current) return;
    setError(problem);
    setStage("STOPPED");
  }, []);

  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      recording.current?.cancel();
      recording.current = null;
    };
  }, []);

  // Start listening as soon as the five seconds since the last time are over
  useEffect(() => {
    if (stage !== "STARTING" || !isReady) return;
    let isCurrent = true;
    record(maxSeconds).then(
      (started) => {
        if (!isCurrent) return started.cancel();
        recording.current = started;
        setLeft(maxSeconds);
        setStage("LISTENING");
      },
      (problem) => isCurrent && fail(microphoneError(problem)),
    );
    return () => {
      isCurrent = false;
    };
  }, [stage, isReady, maxSeconds, fail]);

  const finish = useCallback(async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    setStage("WORKING");
    try {
      const audio = await current.stop();
      if (!isOpen.current) return;
      voiceTurn.used();
      if (about === "MONEY") {
        const draft = await voiceApi.fill(audio, accountId);
        if (isOpen.current) onMoney(draft);
      } else {
        const draft = await voiceApi.tell(audio);
        if (isOpen.current) onInvestment(draft);
      }
    } catch (problem) {
      voiceTurn.refused(problem);
      fail(problem instanceof ApiError ? problem : new ApiError(0, "The recording could not be read. Try again, or type it instead."));
    }
  }, [about, accountId, onMoney, onInvestment, fail]);

  useEffect(() => {
    if (stage !== "LISTENING") return;
    const end = Date.now() + maxSeconds * 1000;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) void finish();
    }, 200);
    return () => clearInterval(timer);
  }, [stage, maxSeconds, finish]);

  /** Each has its own form and length, so what was said so far is thrown away. */
  const change = (next: About) => {
    if (next === about) return;
    recording.current?.cancel();
    recording.current = null;
    setAbout(next);
    setError(null);
    setStage("STARTING");
  };

  return (
    <Dialog title={about === "MONEY" ? "Speak a transaction" : "Speak your investments"} onClose={onClose} narrow>
      <div className="speak">
        {stage !== "WORKING" && <Segments label="What it is about" options={ABOUT} value={about} onChange={change} />}
        <span className={`speak-mic ${stage === "LISTENING" ? "is-listening" : ""}`}>
          <Mic size={28} aria-hidden />
        </span>
        <p className="speak-stage" role="status">
          {stage === "STARTING" && (isReady ? "Turning on the microphone…" : waitText(wait))}
          {stage === "LISTENING" && "Listening"}
          {stage === "WORKING" && "Filling in the form…"}
          {stage === "STOPPED" && "Nothing was filled in"}
        </p>
        <div className="hint">
          {stage === "LISTENING" && left <= 10 ? `Stops by itself in ${left} seconds` : "Say something like"}
          <ul className="speak-examples">
            {EXAMPLES[about].map((example) => (
              <li key={example}>“{example}”</li>
            ))}
          </ul>
        </div>
        <ErrorNote error={error} />
        <p className="hint">
          The recording goes to {settings.sent_to.join(" or ")} to be turned into words. This app doesn't keep it, and nothing is saved
          until you check it.
        </p>
      </div>
      <div className="form-foot">
        <div className="actions">
          <Button onClick={() => onType(about)}>Type instead</Button>
          {stage === "STOPPED" ? (
            <Button
              kind="primary"
              disabled={wait > 0}
              onClick={() => {
                setError(null);
                setStage("STARTING");
              }}
            >
              {wait > 0 ? waitText(wait) : "Speak again"}
            </Button>
          ) : (
            <Button kind="primary" disabled={stage !== "LISTENING"} onClick={() => void finish()}>
              <Square size={14} aria-hidden />
              Done speaking
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

const NOT_ALLOWED = isApp
  ? "Kosh may not use the microphone. Allow it in the phone's settings under Apps, Kosh, Permissions, then speak again."
  : "The browser may not use the microphone. Allow it beside the address bar, then speak again.";

/** What to do when the microphone can't be used. */
export function microphoneError(problem: unknown): ApiError {
  const { name } = problem as DOMException;
  if (name === "NotAllowedError") return new ApiError(0, NOT_ALLOWED);
  if (name === "NotFoundError") return new ApiError(0, "No microphone was found. Plug one in, or type it instead.");
  return new ApiError(0, "The microphone could not be turned on. Close other apps that use it, or type it instead.");
}
