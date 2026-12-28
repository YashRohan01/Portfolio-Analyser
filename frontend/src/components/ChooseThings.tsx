import { ListChecks, X } from "lucide-react";
import { ASSET_NAMES } from "../lib/assets";
import { type Comparison, isAdded, MOST_FUNDS, MOST_THINGS, type Own } from "../lib/comparison";
import { WithLogo } from "./Logo";
import { NumberInput } from "./NumberInput";
import { Segments } from "./Segments";
import { ThingPicker } from "./ThingPicker";
import { Field, Title } from "./ui";

const OWN = [
  { value: "ALL", label: "Everything I own" },
  { value: "MUTUAL_FUND", label: "My mutual funds" },
  { value: "STOCK", label: "My stocks and ETFs" },
  { value: "CHOSEN", label: "I choose" },
] as const satisfies readonly { value: Own; label: string }[];

const COUNTED = [
  { value: "worth", label: "What each is worth" },
  { value: "equally", label: "The same amount in each" },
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
      <Title icon={ListChecks}>What to compare</Title>
      <Segments label="What to compare" options={OWN} value={own} onChange={(next) => onChange({ ...value, own: next })} />
      <div className="choose-things">
        {isFull ? (
          <p className="hint">
            You can compare up to {MOST_THINGS} things, with up to {MOST_FUNDS} added funds among them. Remove one to add another.
          </p>
        ) : (
          <ThingPicker own={chooses} picked={shown} onPick={(thing) => onChange({ ...value, things: [...things, thing] })} />
        )}
        <div className="field">
          <span className="field-label">Count each by</span>
          <Segments
            label="Count each by"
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
                <span className="sub">{isAdded(thing) ? "Added to compare" : ASSET_NAMES[thing.key.split(":")[0]]}</span>
              </WithLogo>
              {isAdded(thing) && !equally && (
                <Field label="Amount to count (₹)">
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
