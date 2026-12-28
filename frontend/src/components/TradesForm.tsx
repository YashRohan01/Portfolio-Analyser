import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { type TradesIn, tradesApi } from "../api/trades";
import type { InvestmentDraft } from "../api/voice";
import { today, weekday } from "../lib/format";
import { isComplete, type Trade, tradeOf, toTrade, unfinished } from "../lib/trades";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { Form } from "./Form";
import { FundPicker, type PickedFund } from "./FundPicker";
import { Heard } from "./Heard";
import { HoldingAfter } from "./HoldingAfter";
import { Segments } from "./Segments";
import { type PickedStock, StockPicker } from "./StockPicker";
import { Table } from "./Table";
import { TradeAmount, tradeNote, TradePrice, TradeUnits, WrittenDate } from "./TradeCells";
import { Button, Dialog, ErrorNote } from "./ui";

const KINDS = [
  { value: "FUND", label: "Mutual fund" },
  { value: "STOCK", label: "Stock or ETF" },
] as const;

const newestFirst = (trades: Trade[]) => [...trades].sort((a, b) => b.date.localeCompare(a.date));

type Props = { spoken: InvestmentDraft; onClose: () => void };

/** Purchases and sales that were told, without a SIP. All of them are checked and saved together. */
export function TradesForm({ spoken, onClose }: Props) {
  const [kind, setKind] = useState(spoken.kind);
  const [fund, setFund] = useState<PickedFund | null>(spoken.fund);
  const [stock, setStock] = useState<PickedStock | null>(spoken.stock);
  const [trades, setTrades] = useState<Trade[]>(() => {
    const told = spoken.trades.map((item, id) => tradeOf(id, item.kind, item.date, item));
    return told.length ? newestFirst(told) : [tradeOf(0, "BUY", today())];
  });
  const account = useAccountChoice({ start: spoken.account_id ?? undefined });

  const picked = kind === "FUND" ? fund && { scheme_code: fund.scheme_code } : stock && { symbol: stock.symbol, price_at: "OPEN" as const };
  const complete = trades.filter(isComplete);
  // As text, so that it only counts as changed when something in it did
  const asked = useDebounced(
    picked && complete.length ? JSON.stringify({ ...picked, trades: complete.map(toTrade), account_id: null }) : "",
  );
  const totals = useQuery({
    queryKey: ["trade-totals", asked],
    queryFn: () => tradesApi.totals(JSON.parse(asked) as TradesIn),
    enabled: !!asked,
    placeholderData: keepPreviousData,
  });
  const save = useSave(
    () => tradesApi.add({ ...picked!, trades: trades.map(toTrade), account_id: account.id, voice_request_id: spoken.request_id }),
    onClose,
    trades.length === 1 ? "Transaction added" : `${trades.length} transactions added`,
  );

  // The answer can be about the rows of a moment ago, so its figures are looked up by what was asked
  const isCurrent = !totals.isPlaceholderData && !!asked;
  const figuresOf = (trade: Trade) => (isCurrent ? totals.data?.trades[complete.indexOf(trade)] : undefined);
  const change = (id: number, values: Partial<Trade>) => setTrades(trades.map((item) => (item.id === id ? { ...item, ...values } : item)));
  const add = (of: Trade["kind"]) => setTrades([tradeOf(Math.max(...trades.map((item) => item.id), 0) + 1, of, today()), ...trades]);
  const cells = (trade: Trade) => ({ trade, figures: figuresOf(trade), onChange: (values: Partial<Trade>) => change(trade.id, values) });

  return (
    <Dialog title="Check your purchases and sales" onClose={onClose} wide>
      <Form
        submit={trades.length === 1 ? "Save transaction" : `Save ${trades.length} transactions`}
        busyText="Saving…"
        busy={save.isPending}
        blocked={(!trades.length && "Add at least one purchase or sale") || unfinished(trades) || (isCurrent && totals.data?.problem)}
        error={save.error}
        onSubmit={() => save.mutate(undefined)}
      >
        <Heard words={spoken.transcript} notes={spoken.notes.map((item) => item.text)} />
        <HoldingAfter totals={totals.data} />
        {isCurrent && totals.data?.problem && <p className="error-note">{totals.data.problem}</p>}
        <ErrorNote error={totals.error} />
        <Segments label="Investment" options={KINDS} value={kind} onChange={setKind} />
        {kind === "STOCK" ? <StockPicker value={stock} onChange={setStock} /> : <FundPicker value={fund} onChange={setFund} />}
        <Table
          size="medium"
          rows={trades}
          rowKey={(trade) => trade.id}
          columns={[
            {
              label: "Date",
              cell: (trade) => (
                <>
                  <span className="date-cell">
                    <WrittenDate
                      label={`Date of ${trade.kind === "BUY" ? "purchase" : "sale"} ${trade.id + 1}`}
                      value={trade.date}
                      onChange={(date) => date && date <= today() && change(trade.id, { date })}
                    />
                    <span className="weekday">{weekday(trade.date)}</span>
                  </span>
                  <span className="sub">{tradeNote(trade, figuresOf(trade))}</span>
                </>
              ),
              bare: true,
            },
            { label: "Amount (₹)", cell: (trade) => <TradeAmount {...cells(trade)} /> },
            { label: "Price (₹)", cell: (trade) => <TradePrice {...cells(trade)} /> },
            { label: "Units", cell: (trade) => <TradeUnits {...cells(trade)} /> },
            {
              label: "Actions",
              kind: "actions",
              cell: (trade) => (
                <Button
                  kind="quiet"
                  aria-label={`Remove ${trade.kind === "BUY" ? "purchase" : "sale"} ${trade.id + 1}`}
                  onClick={() => setTrades(trades.filter((item) => item.id !== trade.id))}
                >
                  Remove
                </Button>
              ),
            },
          ]}
        />
        <div className="actions add-trades">
          <Button onClick={() => add("BUY")}>
            <Plus size={16} aria-hidden />
            Add a purchase
          </Button>
          <Button onClick={() => add("SELL")}>
            <Plus size={16} aria-hidden />
            Add a sale
          </Button>
        </div>
        {account.field("Bank account", { hint: "Purchases are paid from it, and sales go into it" })}
      </Form>
    </Dialog>
  );
}
