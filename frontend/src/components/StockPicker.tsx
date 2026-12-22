import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { type Stock, stocksApi } from "../api/stocks";
import { Button, ErrorNote, Field } from "./ui";

export type PickedStock = Pick<Stock, "symbol" | "name">;

type Props = { value: PickedStock | null; onChange: (stock: PickedStock | null) => void };

const PAUSE = 300; // the search asks Yahoo, so it waits for a pause in the typing

export function StockPicker({ value, onChange }: Props) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), PAUSE);
    return () => clearTimeout(timer);
  }, [text]);
  const stocks = useQuery({
    queryKey: ["stock-search", query],
    queryFn: () => stocksApi.search(query),
    enabled: !value && query.length > 1,
    staleTime: 600_000,
    retry: false,
  });

  if (value) {
    return (
      <div className="field">
        <span className="field-label">Stock or ETF</span>
        <div className="picked">
          <span>
            {value.name} <span className="hint">{value.symbol}</span>
          </span>
          <Button kind="quiet" onClick={() => onChange(null)}>
            Change
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="picker">
      <Field label="Stock or ETF" hint="Type a company name or its NSE or BSE symbol">
        {(field) => <input {...field} type="search" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />}
      </Field>
      <ErrorNote error={stocks.error} />
      {stocks.data?.length === 0 && <p className="hint">Nothing on NSE or BSE matches that.</p>}
      {!!stocks.data?.length && (
        <ul className="options">
          {stocks.data.map((stock) => (
            <li key={stock.symbol}>
              <button type="button" onClick={() => onChange(stock)}>
                {stock.name}
                <span className="sub">
                  {[stock.symbol, stock.exchange, stock.kind === "ETF" ? "ETF" : stock.sector].filter(Boolean).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
