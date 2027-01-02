import { Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ChatAnswer, chatApi } from "../api/chat";
import { type Id, ApiError } from "../api/client";
import { isApp } from "../app/phone";
import type { VoiceSettings } from "../api/voice";
import type { About, Spot } from "../lib/askKosh";
import { type Recording, record } from "../lib/recorder";
import { useWait, voiceTurn, waitText } from "../lib/turn";
import { Button, Dialog, ErrorNote } from "./ui";

const EXAMPLES: Record<About, string[]> = {
  MONEY: [
    "I paid these from my Kotak credit card: 450 to Swiggy, 200 to Uber and 99 for parking",
    "Got 52,000 salary into HDFC today",
    "Moved 5,000 from HDFC to cash",
  ],
  INVESTMENT: [
    "Increase all my SIPs by 500 except this one",
    "SIP of 5,000 in Parag Parikh Flexi Cap direct on the 17th of every month from January 2021. I skipped March 2022",
    "Bought 10 shares of Infosys on 3rd March 2025",
  ],
};

type Props = {
  spot: Pick<Spot, "about" | "accountId" | "onType">;
  /** The SIP whose page is open. */
  sipId?: Id;
  settings: VoiceSettings;
  onAnswer: (answer: ChatAnswer) => void;
  onClose: () => void;
};

type Stage = "STARTING" | "LISTENING" | "WORKING" | "STOPPED";

/** Listens, then hands over what was understood. Whatever page it is opened from, anything can be said. */
export function SpeakDialog({ spot: { about, accountId, onType }, sipId, settings, onAnswer, onClose }: Props) {
  const maxSeconds = settings.investment_seconds;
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
      const answer = await chatApi.speak(audio, [], { sip_id: sipId, account_id: accountId, about });
      if (isOpen.current) onAnswer(answer);
    } catch (problem) {
      voiceTurn.refused(problem);
      fail(problem instanceof ApiError ? problem : new ApiError(0, "The recording could not be read. Try again, or type it instead."));
    }
  }, [about, accountId, sipId, onAnswer, fail]);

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

  return (
    <Dialog title="Speak to Kosh" onClose={onClose} narrow>
      <div className="speak">
        <span className={`speak-mic ${stage === "LISTENING" ? "is-listening" : ""}`}>
          <Mic size={28} aria-hidden />
        </span>
        <p className="speak-stage" role="status">
          {stage === "STARTING" && (isReady ? "Turning on the microphone…" : waitText(wait))}
          {stage === "LISTENING" && "Listening"}
          {stage === "WORKING" && "Working it out…"}
          {stage === "STOPPED" && "Nothing was understood"}
        </p>
        <div className="hint">
          {stage === "LISTENING" && left <= 10 ? `Stops by itself in ${left} seconds` : "Ask for anything, one thing or several, such as"}
          <ul className="speak-examples">
            {EXAMPLES[about].map((example) => (
              <li key={example}>“{example}”</li>
            ))}
          </ul>
        </div>
        <ErrorNote error={error} />
        <p className="hint">
          The recording and the names of your accounts go to {settings.sent_to.join(" or ")} to be understood. Kosh doesn't keep the
          recording, and nothing is saved until you check it.
        </p>
      </div>
      <div className="form-foot">
        <div className="actions">
          <Button onClick={onType}>Type instead</Button>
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
