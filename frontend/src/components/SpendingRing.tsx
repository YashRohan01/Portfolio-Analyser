import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Spending, SpendingPart } from "../api/entries";
import { accountColors, useAccounts } from "../lib/accounts";
import { compactRupees, rupees, share } from "../lib/format";
import { CategoryMark } from "./CategoryChoices";
import { Donut, OTHER, SHOWN } from "./Donut";
import { Segments } from "./Segments";

const GROUPS = [
  { value: "by_category", label: "Category" },
  { value: "by_account", label: "Account" },
] as const;
type Group = (typeof GROUPS)[number]["value"];

type Level = { name: string; parts: SpendingPart[] };

/** What a press on a name in the ring shows: what is inside that part, or everything that was too small for the ring. */
function inside(parts: SpendingPart[], name: string): SpendingPart[] {
  if (name !== OTHER) return withMoney(parts.find((part) => part.name === name)?.parts ?? []);
  const rest = parts.slice(SHOWN);
  const whole = rest.reduce((sum, part) => sum + Number(part.amount), 0);
  return rest.map((part) => ({ ...part, share: Number(part.amount) / whole }));
}

const withMoney = (parts: SpendingPart[]) => parts.filter((part) => Number(part.amount) > 0);

type Props = {
  spending: Pick<Spending, "by_category" | "by_account">;
  /** Leaves out the split by account, where there is only one. */
  single?: boolean;
};

/** Spending as a ring. Each category opens into its subcategories, and each account into its categories. */
export function SpendingRing({ spending, single }: Props) {
  const accounts = useAccounts();
  const [group, setGroup] = useState<Group>("by_category");
  const [path, setPath] = useState<string[]>([]);
  const ring = useRef<HTMLDivElement>(null);
  // The name that was pressed is gone once its part is open, so the keyboard goes on from the way back.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    if (path.length) ring.current?.querySelector<HTMLElement>(".trail span:last-of-type button")?.focus();
  }, [path]);
  const start = withMoney(spending[group] ?? []);
  const levels: Level[] = [{ name: group === "by_category" ? "All categories" : "All accounts", parts: start }];
  for (const name of path) {
    const parts = inside(levels[levels.length - 1].parts, name);
    if (!parts.length) break; // it isn't there in this period
    levels.push({ name, parts });
  }
  const { parts } = levels[levels.length - 1];
  const [largest] = parts;
  if (!largest) return null;
  const opens = (name: string) => inside(parts, name).length > 0;
  const back = levels.slice(0, -1);
  const total = parts.reduce((sum, part) => sum + Number(part.amount), 0);
  return (
    <div ref={ring} className="ring">
      {!single && (
        <Segments
          label="Split the ring by"
          options={GROUPS}
          value={group}
          onChange={(next) => {
            setGroup(next);
            setPath([]);
          }}
        />
      )}
      {back.length > 0 && (
        <nav className="trail" aria-label="Where you are in the ring">
          {back.map((level, index) => (
            <span key={index}>
              <button type="button" className="text-button" onClick={() => setPath(path.slice(0, index))}>
                {level.name}
              </button>
              {" / "}
            </span>
          ))}
          <b>{levels[levels.length - 1].name}</b>, {rupees(total)}
        </nav>
      )}
      {!back.length && parts.some((part) => opens(part.name)) && (
        <p className="hint">Press a name to see its {group === "by_category" ? "subcategories" : "categories"}.</p>
      )}
      <Donut
        slices={parts.map((part) => ({ name: part.name, value: part.amount, share: String(part.share) }))}
        label={group === "by_category" ? "Expenses by category" : "Expenses by account"}
        colors={group === "by_account" && !back.length ? accountColors(parts, accounts.data) : undefined}
        amounts
        picture={
          group === "by_category" || back.length
            ? (name) => <CategoryMark id={parts.find((part) => part.name === name)?.ref ?? null} />
            : undefined
        }
        opens={opens}
        onOpen={(name) => setPath([...levels.slice(1).map((level) => level.name), name])}
        middle={
          <>
            <span className="sub">{largest.name}</span>
            <strong>{compactRupees(Number(largest.amount))}</strong>
            <Against now={largest.amount} before={largest.previous} short />
          </>
        }
      />
    </div>
  );
}

/** Spending more is shown in red and less in green, and always in words too. */
export function Against({ now, before, short }: { now: string; before: string; short?: boolean }): ReactNode {
  const [present, past] = [Number(now), Number(before)];
  if (!past) return <span className="sub">{short ? "new" : "Nothing to compare with yet"}</span>;
  const change = present / past - 1;
  if (Math.abs(change) < 0.005) return <span className="sub">same as before</span>;
  const text = `${share(Math.abs(change))} ${change > 0 ? "more" : "less"}`;
  return <span className={change > 0 ? "sub down" : "sub up"}>{short ? text : `${text} than the period before`}</span>;
}
