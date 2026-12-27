import { useKept } from "../lib/place";
import { AddTransaction } from "../components/AddTransaction";
import { FundTransactions } from "../components/FundTransactions";
import { Page } from "../components/Layout";
import { Segments } from "../components/Segments";
import { StockTransactions } from "../components/StockTransactions";

const KINDS = [
  { value: "fund", label: "Mutual funds" },
  { value: "stock", label: "Stocks and ETFs" },
] as const;

export function TransactionsPage() {
  const [kind, setKind] = useKept<"fund" | "stock">("tab", "fund");
  return (
    <Page
      title="Transactions"
      lead="Every purchase and sale of your funds, stocks and ETFs."
      actions={<AddTransaction key={kind} start={kind} />}
    >
      <Segments tabs label="Transactions" options={KINDS} value={kind} onChange={setKind} />
      {kind === "fund" ? <FundTransactions /> : <StockTransactions />}
    </Page>
  );
}
