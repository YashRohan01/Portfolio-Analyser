import { type InputHTMLAttributes, useLayoutEffect, useReducer, useRef, useState } from "react";
import { grouped, groupedInside, settled, ungrouped } from "../lib/numberText";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: string;
  /** Used like the one of an input. The value has no commas. */
  onChange: (event: { target: { value: string } }) => void;
  /** Rupees, so the sign stands in front. */
  money?: boolean;
};

/** Where the caret goes to stand behind this many characters, not counting commas. */
function placeAfter(count: number, text: string): number {
  let at = 0;
  for (let seen = 0; seen < count && at < text.length; at++) if (text[at] !== ",") seen++;
  return at;
}

/**
 * A number with commas the Indian way, which come by themselves while typing. `min`, `max` and `step` work as on a
 * number input, but are checked in problems.ts, because a browser takes no commas in a number input.
 */
export function NumberInput({ value, onChange, money, placeholder, step = "1", inputMode, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const [typed, setTyped] = useState(value); // also what doesn't count yet, such as the dot in "5."
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const plain = settled(typed) === value ? typed : value;
  const shown = grouped(plain);

  // Commas come and go, and the caret stays behind the same digit
  useLayoutEffect(() => {
    if (caret.current === null || document.activeElement !== input.current) return;
    const at = placeAfter(caret.current, shown);
    input.current?.setSelectionRange(at, at);
    caret.current = null;
  });

  const change = (target: HTMLInputElement, how?: string) => {
    let next = ungrouped(target.value);
    let before = (ungrouped(target.value.slice(0, target.selectionStart ?? undefined)) ?? "").length;
    if (next === null) {
      // Not a number, so nothing changes
      const added = target.value.length - shown.length;
      before = shown.slice(0, Math.max((target.selectionStart ?? 0) - added, 0)).replace(/,/g, "").length;
      next = plain;
    } else if (next === plain && target.value.length < shown.length && how?.startsWith("deleteContent")) {
      // Only a comma was deleted, so the digit beside it goes
      if (how === "deleteContentBackward") before = Math.max(before - 1, 0);
      next = plain.slice(0, before) + plain.slice(before + 1);
    }
    caret.current = before;
    redraw();
    setTyped(next);
    if (settled(next) !== value) onChange({ target: { value: settled(next) } });
  };

  const box = (
    <input
      {...props}
      ref={input}
      type="text"
      inputMode={inputMode ?? (step === "1" ? "numeric" : "decimal")}
      autoComplete="off"
      data-number
      step={step}
      placeholder={placeholder && groupedInside(placeholder)}
      value={shown}
      onChange={(event) => change(event.target, (event.nativeEvent as InputEvent).inputType)}
    />
  );
  if (!money) return box;
  return (
    <span className="money-box">
      <span aria-hidden>₹</span>
      {box}
    </span>
  );
}
