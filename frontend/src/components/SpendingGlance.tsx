import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { entriesApi } from "../api/entries";
import { useAccounts } from "../lib/accounts";
import { monthYear, rupees, today } from "../lib/format";
import { useKept } from "../lib/place";
import { AccountPickCards } from "./AccountCards";
import { Bone } from "./Skeleton";
import { SpendingBars } from "./SpendingBars";
import { ErrorNote } from "./ui";

const FEW = 6;

/** This month's spending from the accounts that are ticked, or from all of them. */
export function SpendingGlance() {
  const accounts = useAccounts();
  const [kept, setChosen] = useKept<number[]>("glance accounts", []);
  const open = accounts.data?.filter((item) => !item.closed_on) ?? [];
  const chosen = kept.filter((id) => open.some((item) => item.id === id));
  const until = today();
  const since = `${until.slice(0, 8)}01`;
  const spending = useQuery({
    queryKey: ["spending", since, until, chosen],
    queryFn: () => entriesApi.spending({ since, until, account_id: chosen }),
    enabled: open.length > 0,
    placeholderData: keepPreviousData,
  });
  const parts = spending.data?.by_category.filter((part) => Number(part.amount) > 0) ?? [];
  const names = open.filter((item) => chosen.includes(item.id)).map((item) => item.name);
  return (
    <section className="stack">
      <div className="section-head">
        <div>
          <h2>Accounts and spending</h2>
          <span className="hint">
            {open.length
              ? "Tick one or more accounts to see what was spent from them."
              : "See your balances and what you spend beside your investments."}
          </span>
        </div>
        <Link to={open.length ? "/spending" : "/accounts"}>{open.length ? "All spending" : "Add an account"}</Link>
      </div>
      <ErrorNote error={accounts.error ?? spending.error} />
      {accounts.isPending && <Bone height={7} />}
      {open.length > 0 && (
        <>
          <AccountPickCards accounts={open} chosen={chosen} onChange={setChosen} />
          <div className="card">
            <div className="section-head">
              <div>
                <h3>Where the money went</h3>
                <span className="hint">
                  {monthYear(since)} so far, from {names.length ? names.join(", ") : "all accounts"}
                </span>
              </div>
              {spending.data && <strong className="figure">{rupees(spending.data.total)}</strong>}
            </div>
            {spending.isPending && <Bone height={8} />}
            {parts.length > 0 && (
              <SpendingBars key={parts.map((part) => `${part.ref} ${part.amount}`).join()} parts={parts.slice(0, FEW)} wide />
            )}
            {parts.length > FEW && (
              <p className="hint">
                These are the {FEW} largest of {parts.length} categories.
              </p>
            )}
            {spending.data && !parts.length && (
              <p className="hint">Nothing was spent from {names.length ? "these accounts" : "your accounts"} this month.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
