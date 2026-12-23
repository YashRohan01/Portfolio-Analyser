import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { type Entry, entriesApi } from "../api/entries";
import { entryLook } from "../lib/categoryIcons";
import { nearDate, rupeesExact } from "../lib/format";
import { AccountName } from "./AccountCards";
import { useCategories } from "./CategoryFields";
import { entryTitle, useEntryActions } from "./MoneyTable";
import { Bone } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

const FEW = 8;

const amountOf = (entry: Entry) => {
  if (entry.kind === "INCOME") return `+${rupeesExact(entry.amount)}`;
  if (entry.kind === "EXPENSE") return `−${rupeesExact(entry.amount)}`;
  return rupeesExact(entry.amount);
};
const TONES: Partial<Record<Entry["kind"], string>> = { INCOME: "up", EXPENSE: "down" };

type Props = { accounts: number[]; since: string; until: string; period: string };

/** The newest transactions of the chosen accounts. A press on one opens it. */
export function LastRecords({ accounts, since, until, period }: Props) {
  const { edit, form } = useEntryActions();
  const categories = useCategories();
  const filter = { account_id: accounts, since, until, limit: FEW };
  const page = useQuery({
    queryKey: ["entries", "last", filter],
    queryFn: () => entriesApi.list(filter),
    placeholderData: keepPreviousData,
  });
  const more = `/spending${accounts.length ? `?${accounts.map((id) => `account=${id}`).join("&")}` : ""}`;
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <Title icon={History}>Last records</Title>
          <span className="hint">{period}</span>
        </div>
        <Link to={more}>Show more</Link>
      </div>
      <ErrorNote error={page.error} />
      {page.isPending && <Bone height={16} />}
      {form}
      <ul className="records">
        {page.data?.items.map((entry) => {
          const { icon: Icon, color } = entryLook(entry, categories.data ?? []);
          const title = entryTitle(entry);
          return (
            <li key={entry.id}>
              <button type="button" className="record" disabled={entry.kind === "CORRECTION"} onClick={() => edit(entry)}>
                <span className="round-icon" style={{ "--color": color } as CSSProperties}>
                  <Icon size={18} aria-hidden />
                </span>
                <span className="record-what">
                  <b>{title}</b>
                  <span className="sub">
                    {entry.kind === "TRANSFER"
                      ? "Transfer"
                      : entry.kind === "CORRECTION"
                        ? "Correction"
                        : (entry.subcategory_name ?? entry.category_name ?? "What was this for?")}
                  </span>
                  <span className="sub">
                    <AccountName id={entry.account_id} name={entry.account_name} />
                  </span>
                  {entry.note && entry.note !== title && <i className="sub">“{entry.note}”</i>}
                </span>
                <span className="record-money">
                  <b className={TONES[entry.kind]}>{amountOf(entry)}</b>
                  <span className="sub">{nearDate(entry.entry_date)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {page.data?.total === 0 && (
        <p className="hint">
          Nothing in this period. Add what you spend or receive with the buttons at the top, typed or spoken.
        </p>
      )}
    </section>
  );
}
