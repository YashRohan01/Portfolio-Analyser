import { Check } from "lucide-react";
import { useState } from "react";
import type { Account } from "../api/accounts";
import { ACCOUNT_COLORS } from "../lib/accounts";
import { AccountCard, Dot } from "./AccountCards";
import { Field } from "./ui";

type Props = {
  color: string;
  onChange: (color: string) => void;
  preview: Pick<Account, "name" | "bank" | "last4" | "type" | "balance" | "credit_limit" | "card_shows">;
};

/** The colour of an account, picked from a few or typed, with the card as it will look. */
export function ColorStep({ color, onChange, preview }: Props) {
  const [text, setText] = useState(ACCOUNT_COLORS.some((item) => item.value === color) ? "" : color);
  const pick = (value: string) => {
    setText("");
    onChange(value);
  };
  return (
    <div className="color-step">
      <div className="stack">
        <p className="hint">It marks this account in lists, filters and charts, always next to its name.</p>
        <div className="swatches" role="group" aria-label="Account colour">
          {ACCOUNT_COLORS.map((item) => (
            <button key={item.value} type="button" className="pick" aria-pressed={item.value === color} onClick={() => pick(item.value)}>
              <Dot color={item.value} />
              {item.name}
              {item.value === color && <Check size={16} aria-hidden />}
            </button>
          ))}
        </div>
        <Field label="Your own colour, optional">
          {(field) => (
            <div className="color-own">
              <input
                {...field}
                type="text"
                placeholder="e.g. #2DD4BF"
                pattern="#[0-9A-Fa-f]{6}"
                title="Invalid colour. Write it like #2DD4BF."
                maxLength={7}
                value={text}
                onChange={(event) => {
                  const next = event.target.value.trim();
                  setText(next);
                  if (/^#[0-9A-Fa-f]{6}$/.test(next)) onChange(next.toUpperCase());
                }}
              />
              <input
                type="color"
                aria-label="Pick from all colours"
                value={color}
                onChange={(event) => {
                  setText(event.target.value.toUpperCase());
                  onChange(event.target.value.toUpperCase());
                }}
              />
            </div>
          )}
        </Field>
      </div>
      <div className="stack">
        <h3>How it will look</h3>
        <AccountCard account={{ ...preview, name: preview.name || "Your account" }} color={color} />
      </div>
    </div>
  );
}
