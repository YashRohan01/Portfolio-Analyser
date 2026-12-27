/** What is wrong with an answer, always with how to put it right. The rules are the ones on the input itself. */
import { longDate, lowerFirst, today } from "./format";
import { grouped, ungrouped } from "./numberText";

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement;
export const CONTROLS = "input, textarea, button[data-choice]"; // the button of a list to choose from

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** "Amount deposited (₹), optional" as "Amount deposited". */
const bare = (label: string) => label.replace(/\s*\([^)]*\)/g, "").replace(/, optional$/, "");

/** The same inside a sentence, so "amount deposited". A short form such as "NAV" keeps its capitals. */
export function plainName(label: string): string {
  const text = bare(label);
  return /^[A-Z]{2}/.test(text) ? text : lowerFirst(text);
}

const labelOf = (input: Control) => input.labels?.[0]?.textContent || input.getAttribute("aria-label") || "Answer";
/** A control that stands for more than itself brings its own title in `data-title`. */
const titleOf = (input: Control) => input.dataset.title ?? bare(labelOf(input));

function nameOf(input: Control): string {
  const name = plainName(labelOf(input));
  return name.endsWith(" on") ? `“${name}” date` : name; // "Matures on" does not read as a name by itself
}

const decimals = (step: string) => step.split(".")[1]?.length ?? 0;

const tooLow = (min: string) => (Number(min) < 1 && Number(min) > 0 ? "Enter more than 0." : `Enter ${grouped(min)} or more.`);
const tooHigh = (max: string) => `Enter ${grouped(max)} or less.`;
const tooExact = (step: string) => (decimals(step) ? `Use at most ${decimals(step)} decimals.` : "Use a whole number.");

/** The rules of a NumberInput, which a browser doesn't check because of the commas in it. */
function numberProblem({ value, min, max, step }: HTMLInputElement): string | null {
  const plain = ungrouped(value);
  const number = Number(plain ?? value); // very small ones can come as 1e-7
  if (!plain ? Number.isNaN(number) : /^-?\.?$/.test(plain)) return "Invalid number. Use digits only.";
  if (min && number < Number(min)) return tooLow(min);
  if (max && number > Number(max)) return tooHigh(max);
  const places = plain?.split(".")[1]?.replace(/0+$/, "").length ?? 0;
  return step !== "any" && places > decimals(step) ? tooExact(step) : null;
}

/**
 * Whether an input event is the whole change. A list or a checkbox sends "input" before its "change", and drawing
 * the form again in between would put the old answer back.
 */
export const isTyped = (target: EventTarget) => target instanceof HTMLInputElement && !["checkbox", "radio"].includes(target.type);

/** A control can also bring its own message in `data-problem`, for rules that HTML does not know. */
export function problemOf(input: Control, name = nameOf(input)): string | null {
  if (input.disabled) return null;
  if (input.dataset.problem) return input.dataset.problem;
  if (input instanceof HTMLButtonElement)
    return input.getAttribute("aria-required") === "true" && !input.value ? "Choose one from the list." : null;
  const { validity, value } = input;
  const { type, min, max, step, minLength } = input as HTMLInputElement;
  const isDate = type === "date";
  if (validity.badInput && type === "time") return "This time is not complete. Fill in the hours and minutes.";
  if (validity.badInput) return isDate ? "This date is not complete. Fill in the day, month and year." : "Invalid number. Use digits only.";
  if (validity.valueMissing) {
    if (isDate) return "Pick a date.";
    if (type === "file") return "Choose a file from your computer.";
    return `Enter the ${name}.`;
  }
  if (!value) return null;
  if (input.dataset.number !== undefined) return numberProblem(input as HTMLInputElement);
  if (type === "email" && !EMAIL.test(value)) return "Invalid email. Write it like name@example.com.";
  if (minLength > 0 && value.length < minLength) return `Too short. Add ${minLength - value.length} more, to make ${minLength} characters.`;
  if (validity.rangeUnderflow) {
    if (isDate) return `Too early. Pick ${longDate(min)} or later.`;
    return tooLow(min);
  }
  if (validity.rangeOverflow) {
    if (type === "time") return "This time hasn't come yet. Pick an earlier one.";
    if (!isDate) return tooHigh(max);
    return max === today() ? "This date is in the future. Pick today or earlier." : `Too late. Pick ${longDate(max)} or earlier.`;
  }
  if (validity.stepMismatch) return tooExact(step);
  if (validity.patternMismatch && input.title) return input.title;
  return validity.valid ? null : input.validationMessage;
}

export type Problem = {
  input: Control;
  /** The label, without its unit. */
  title: string;
  /** How to put it right. */
  text: string;
  /** Nothing is filled in yet, so there is nothing wrong with it either. */
  missing: boolean;
};

/** Everything in a form that still needs the user. Tools beside the answers, such as the bar for bulk changes, don't count. */
export function problemsIn(form: HTMLFormElement): Problem[] {
  return [...form.querySelectorAll<Control>(CONTROLS)]
    .filter((input) => input.form === form && !input.closest("[data-aside]"))
    .flatMap((input) => {
      const text = problemOf(input);
      return text ? [{ input, title: titleOf(input), text, missing: !input.value && !input.validity.badInput }] : [];
    });
}

let pressed = false;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => (pressed = true), true);
  for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, () => (pressed = false), true);
}

/** Leaving a field by pressing a button must not move that button away before the press is over. */
export function afterPress(run: () => void) {
  if (!pressed) return run();
  const once = () => {
    document.removeEventListener("pointerup", once, true);
    document.removeEventListener("pointercancel", once, true);
    setTimeout(run);
  };
  document.addEventListener("pointerup", once, true);
  document.addEventListener("pointercancel", once, true);
}
