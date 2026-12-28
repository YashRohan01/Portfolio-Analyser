import { ListChecks, X } from "lucide-react";
import { ASSET_NAMES } from "../lib/assets";
import { type Comparison, isAdded, MOST_FUNDS, MOST_THINGS, type Own } from "../lib/comparison";
import { WithLogo } from "./Logo";
import { NumberInput } from "./NumberInput";
import { Segments } from "./Segments";
import { ThingPicker } from "./ThingPicker";
import { Field, Title } from "./ui";

const OWN = [
  { value: "ALL", label: "All" },
  { value: "MUTUAL_FUND", label: "Mutual funds" },
  { value: "STOCK", label: "Stocks and ETFs" },
  { value: "CHOSEN", label: "Pick" },
] as const satisfies readonly { value: Own; label: string }[];

const COUNTED = [
  { value: "worth", label: "Current value" },
  { value: "equally", label: "Equal amounts" },
] as const;

type Props = { value: Comparison; onChange: (next: Comparison) => void };

/** What the calculator looks at: all of the portfolio, a part of it, or any mix with funds that aren't owned. */
export function ChooseThings({ value, onChange }: Props) {
  const { own, things, equally } = value;
  const chooses = own === "CHOSEN";
  const shown = things.filter((thing) => chooses || isAdded(thing));
  const isFull = things.filter(isAdded).length >= MOST_FUNDS || things.length >= MOST_THINGS;
  const setAmount = (key: string, amount: string) =>
    onChange({ ...value, things: things.map((thing) => (thing.key === key ? { ...thing, amount } : thing)) });
  return (
    <section className="card">
      <Title icon={ListChecks}>Choose investments</Title>
      <Segments label="Choose investments" options={OWN} value={own} onChange={(next) => onChange({ ...value, own: next })} />
      <div className="choose-things">
        {isFull ? (
          <p className="hint">
            You can compare up to {MOST_THINGS} things, with up to {MOST_FUNDS} added funds among them. Remove one to add another.
          </p>
        ) : (
          <ThingPicker own={chooses} picked={shown} onPick={(thing) => onChange({ ...value, things: [...things, thing] })} />
        )}
        <div className="field">
          <span className="field-label">Count by</span>
          <Segments
            label="Count by"
            options={COUNTED}
            value={equally ? "equally" : "worth"}
            onChange={(next) => onChange({ ...value, equally: next === "equally" })}
          />
        </div>
      </div>
      {shown.length > 0 && (
        <ul className="things" aria-label="Added">
          {shown.map((thing) => (
            <li key={thing.key}>
              <WithLogo name={thing.name}>
                {thing.name}
                <span className="sub">{isAdded(thing) ? "Not yours, added here" : ASSET_NAMES[thing.key.split(":")[0]]}</span>
              </WithLogo>
              {isAdded(thing) && !equally && (
                <Field label="Amount (₹)">
                  {(field) => (
                    <NumberInput
                      {...field}
                      money
                      required
                      min="1"
                      max="999999999999"
                      value={thing.amount!}
                      onChange={(event) => setAmount(thing.key, event.target.value)}
                    />
                  )}
                </Field>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${thing.name}`}
                onClick={() => onChange({ ...value, things: things.filter((item) => item.key !== thing.key) })}
              >
                <X size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
