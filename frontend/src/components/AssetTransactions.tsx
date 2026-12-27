import { Eye } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { Id } from "../api/client";
import { type AssetTransaction, assetsApi } from "../api/assets";
import { longDate, rupeesExact } from "../lib/format";
import { useSave } from "../lib/useSave";
import { AccountName } from "./AccountCards";
import { RowActions } from "./RowActions";
import { Table } from "./Table";
import { ErrorNote } from "./ui";

const WHAT: Record<AssetTransaction["what"], string> = {
  OPENING: "Deposited",
  INSTALMENT: "Instalment",
  INTEREST: "Interest",
  CLOSING: "Closed",
  DEPOSIT: "Deposited",
  WITHDRAW: "Withdrawn",
  BUY: "Bought",
  SELL: "Sold",
  INCOME: "Income",
};

/** Some of these rows only exist as a part of something larger, so what is deleted is said in the menu. */
function deleteLabel({ removes, monthly }: AssetTransaction): string {
  if (removes === "INVESTMENT") return "Hold to delete the whole deposit";
  if (removes === "CLOSING") return "Hold to undo the closing";
  return monthly ? "Hold to delete every month" : "Hold to delete";
}

const remove = ({ removes, investment_id, entry_id }: AssetTransaction) => {
  if (removes === "INVESTMENT") return assetsApi.remove(investment_id);
  if (removes === "CLOSING") return assetsApi.reopen(investment_id);
  return assetsApi.removeEntry(investment_id, entry_id!);
};

/** Money into and out of deposits, metals and the other assets. */
export function AssetTransactions({ items, marked }: { items: AssetTransaction[]; marked?: Id }) {
  const navigate = useNavigate();
  const removal = useSave(remove, undefined, (item) => (item.removes === "CLOSING" ? `${item.name} is open again` : "Transaction deleted"));
  const markedAt = marked ? items.findIndex((item) => item.entry_id === marked) : -1;
  return (
    <>
      <ErrorNote reveal error={removal.error} />
      <Table
        size="medium"
        rows={items.map((item, index) => ({ ...item, index }))}
        rowKey={(item) => item.index} // one entry can stand for many months
        marked={markedAt < 0 ? undefined : markedAt}
        columns={[
          {
            label: "Name",
            bare: true,
            cell: (item) => (
              <>
                <Link to={`/assets/${item.investment_id}`}>{item.name}</Link>
                <span className="sub">{item.type_name}</span>
              </>
            ),
          },
          { label: "Date", brief: "under", cell: (item) => <span className="date-cell">{longDate(item.on)}</span> },
          {
            label: "Type",
            cell: (item) => (
              <>
                <span className={item.direction === "IN" ? "chip chip-good" : "chip"}>{WHAT[item.what]}</span>
                {item.label && <span className="sub">{item.label}</span>}
                {item.monthly && <span className="sub">Every month</span>}
              </>
            ),
          },
          {
            label: "Account",
            cell: (item) => (item.account_id ? <AccountName id={item.account_id} name={item.account_name ?? ""} /> : "None"),
          },
          { label: "Amount", brief: "value", kind: "number", cell: (item) => rupeesExact(item.amount) },
          {
            label: "Actions",
            kind: "actions",
            cell: (item) => (
              <RowActions
                of={`${item.name}, ${WHAT[item.what].toLowerCase()} on ${longDate(item.on)}`}
                onDelete={item.removes ? () => removal.mutate(item) : undefined}
                deleteLabel={deleteLabel(item)}
                busy={removal.isPending}
                more={[{ label: "Open", icon: Eye, onSelect: () => navigate(`/assets/${item.investment_id}`) }]}
              />
            ),
          },
        ]}
      />
    </>
  );
}
