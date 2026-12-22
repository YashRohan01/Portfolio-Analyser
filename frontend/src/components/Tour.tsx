import { Check, Mic, Pause, Play, TrendingUp, Wallet } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { isStill } from "../lib/drawing";
import { rupees } from "../lib/format";

const STEPS = [
  { title: "Add your accounts and investments.", icon: Wallet, scene: <Owned /> },
  { title: "Log spending by typing or speaking.", icon: Mic, scene: <Spoken /> },
  { title: "See your net worth, returns and how your money is spread.", icon: TrendingUp, scene: <Worth /> },
];

const at = (index: number) => ({ "--i": index }) as CSSProperties;

/** How the app works, in three steps that play one after the other. Pressing a step shows it at once. */
export function Tour({ paused, onPause }: { paused: boolean; onPause: (paused: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [round, setRound] = useState(0);
  const go = (next: number) => {
    setStep(next);
    setRound(round + 1); // starts its time again, also for the step that is already open
  };
  return (
    <section className={paused ? "tour paused" : "tour"} aria-label="How it works">
      <ol className="tour-steps">
        {STEPS.map(({ title, icon: Icon }, index) => (
          <li key={title}>
            <button type="button" className="tour-step" aria-pressed={index === step} onClick={() => go(index)}>
              <span className="tour-icon">
                <Icon size={18} aria-hidden />
              </span>
              <span>
                {index + 1}. {title}
              </span>
              {index === step && <i key={round} className="tour-time" onAnimationEnd={() => go((step + 1) % STEPS.length)} />}
            </button>
          </li>
        ))}
      </ol>
      <div className="tour-stage">
        <div className="tour-head">
          <span className="chip">Example</span>
          <button
            type="button"
            className="icon-button"
            aria-label={paused ? "Play the motion" : "Pause the motion"}
            onClick={() => onPause(!paused)}
          >
            {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
          </button>
        </div>
        <div key={`${step}-${round}`} className="tour-scene">
          {STEPS[step].scene}
        </div>
      </div>
    </section>
  );
}

const OWNED = [
  { name: "Kotak Savings", kind: "Bank account", value: 142850, color: "#E5484D" },
  { name: "Kotak Zen", kind: "Credit card", value: -24620, color: "#F5D90A" },
  { name: "Nifty 50 index fund", kind: "Mutual fund, monthly SIP", value: 518640, color: "#3E63DD" },
];

function Owned() {
  return (
    <ul className="tour-list">
      {OWNED.map((item, index) => (
        <li key={item.name} className="tour-row" style={at(index)}>
          <i style={{ background: item.color }} />
          <span>
            <b>{item.name}</b>
            <span className="sub">{item.kind}</span>
          </span>
          <b className="num">{item.value < 0 ? `${rupees(-item.value)} owed` : rupees(item.value)}</b>
        </li>
      ))}
    </ul>
  );
}

const WORDS = "Paid 450 on Swiggy for dinner from Kotak".split(" ");
const FILLED: { label: string; value: ReactNode }[] = [
  { label: "Amount", value: "₹450" },
  { label: "Category", value: "Food delivery" },
  { label: "Paid from", value: "Kotak Savings" },
];

function Spoken() {
  return (
    <div className="tour-spoken">
      <p className="tour-said">
        <span className="tour-voice" aria-hidden>
          {Array.from({ length: 9 }, (_, index) => (
            <i key={index} style={at(index)} />
          ))}
        </span>
        <span>
          {WORDS.map((word, index) => (
            <span key={word} className="tour-word" style={at(index)}>
              {word}{" "}
            </span>
          ))}
        </span>
      </p>
      <dl className="tour-filled">
        {FILLED.map((item, index) => (
          <div key={item.label} style={at(index)}>
            <dt>
              {item.label} <Check size={14} aria-hidden />
            </dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const TOTAL = 4872450;
const LINE = "0,92 40,86 80,78 120,83 160,64 200,58 240,50 280,42 320,36 360,22 400,14";
const PUT_IN = "0,94 400,46";
const SPREAD = [
  { name: "Equity", share: 62, color: "var(--series-1)" },
  { name: "Debt", share: 21, color: "var(--series-4)" },
  { name: "Cash", share: 10, color: "var(--series-8)" },
  { name: "Gold", share: 7, color: "var(--series-3)" },
];

/** Counts up to a number, fast at first and slowly at the end. */
function useCount(to: number, time = 1300): number {
  const [value, setValue] = useState(() => (isStill() ? to : 0));
  useEffect(() => {
    if (isStill()) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function count(now) {
      const part = Math.min(1, Math.max(0, now - start) / time);
      setValue(to * (1 - (1 - part) ** 4));
      if (part < 1) frame = requestAnimationFrame(count);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, time]);
  return value;
}

function Worth() {
  const value = useCount(TOTAL);
  return (
    <div className="tour-worth">
      <p>
        <span className="sub">Net worth</span>
        <strong className="num">
          <span aria-hidden>{rupees(value)}</span>
          <span className="visually-hidden">{rupees(TOTAL)}</span>
        </strong>
        <span className="up">+14.2% in a year</span>
      </p>
      <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden>
        <polyline className="tour-put-in" points={PUT_IN} />
        <polyline className="tour-line" points={LINE} />
      </svg>
      <div className="tour-spread" aria-hidden>
        {SPREAD.map((part, index) => (
          <i key={part.name} style={{ ...at(index), flexGrow: part.share, background: part.color }} />
        ))}
      </div>
      <ul className="legend">
        {SPREAD.map((part) => (
          <li key={part.name}>
            <i className="dot" style={{ background: part.color }} />
            {part.name} {part.share}%
          </li>
        ))}
      </ul>
    </div>
  );
}
