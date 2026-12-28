import { ArrowLeftRight } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { type Transaction, transactionsApi } from "../api/transactions";
import { of, transactionsOutline } from "../lib/outlines";
import { useKept } from "../lib/place";
import { Choose } from "./Choose";
import { usePages } from "./Pager";
import { Handoff } from "./Skeleton";
import { Found, useTransactionFilters } from "./TransactionFilters";
import { TransactionsTable } from "./TransactionsTable";
import { ErrorNote, Field } from "./ui";

const TYPES = [
  { value: "ALL", label: "All types" },
  { value: "BUY", label: "Bought" },
  { value: "SIP", label: "SIP purchases" },
  { value: "SELL", label: "Sold" },
] as const;
type Type = (typeof TYPES)[number]["value"];

/** The same split as the types in the table. */
const ASKED: Record<Type, { txn_type?: Transaction["txn_type"]; by_sip?: boolean }> = {
  ALL: {},
  BUY: { txn_type: "BUY", by_sip: false },
  SIP: { by_sip: true },
  SELL: { txn_type: "SELL" },
};

/** Everything bought and sold of one fund, the latest first. */
export function FundHistory({ scheme }: { scheme: string }) {
  const [type, setType] = useKept<Type>("type", "ALL");
  const [asked] = useSearchParams(); // a link can lead to one transaction
  const { narrowing, isNarrowed, fields, clear } = useTransactionFilters(asked.get("on"));
  const page = usePages(["transactions", "fund", scheme, narrowing, type], (paging) =>
    transactionsApi.list({ scheme_code: scheme, ...narrowing, ...ASKED[type], ...paging }),
  );
  return (
    <>
      {fields(
        <Field label="Type">{(field) => <Choose {...field} value={type} choices={TYPES} onChange={setType} />}</Field>,
        false,
      )}
      <ErrorNote error={page.error} />
      <Handoff data={page.data} outline={of(transactionsOutline, scheme)} error={page.error} what="transactions">
        {({ items, total }) => (
          <Found
            icon={ArrowLeftRight}
            title="Transactions"
            total={total}
            isNarrowed={isNarrowed || type !== "ALL"}
            onClear={() => {
              clear();
              setType("ALL");
            }}
            tip="Try other dates or another type."
          >
            <TransactionsTable items={items} showFund={false} marked={asked.get("show") ?? undefined} />
            {page.pager}
          </Found>
        )}
      </Handoff>
    </>
  );
}
