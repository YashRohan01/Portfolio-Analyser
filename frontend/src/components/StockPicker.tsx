import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type Stock, stocksApi } from "../api/stocks";
import { useDebounced } from "../lib/useDebounced";
import { Combobox } from "./Combobox";

export type PickedStock = Pick<Stock, "symbol" | "name">;

type Props = { value: PickedStock | null; onChange: (stock: PickedStock | null) => void };

export function StockPicker({ value, onChange }: Props) {
  const [text, setText] = useState("");
  const query = useDebounced(text.trim());
  const stocks = useQuery({
    queryKey: ["stock-search", query],
    queryFn: () => stocksApi.search(query),
    enabled: !value && query.length > 1,
    placeholderData: keepPreviousData,
    staleTime: 600_000,
    retry: false,
  });
  const options = !value && text.trim().length > 1 ? stocks.data : undefined;
  return (
    <Combobox
      required
      missing={value ? undefined : "Search for the stock or ETF and pick it from the list."}
      label="Stock or ETF"
      example="e.g. Infosys or INFY"
      hint={value ? value.symbol : "Type a company name or its NSE or BSE symbol"}
      text={value ? value.name : text}
      onText={(next) => {
        setText(next);
        if (value) onChange(null);
      }}
      options={options?.map((stock) => ({
        key: stock.symbol,
        title: stock.name,
        sub: [stock.symbol, stock.exchange, stock.kind === "ETF" ? "ETF" : stock.sector].filter(Boolean).join(", "),
        logo: { name: stock.name, isin: stock.isin },
      }))}
      onPick={(key) => onChange(stocks.data!.find((stock) => stock.symbol === key)!)}
      empty={
        value
          ? "Type to look for another one."
          : text.trim().length < 2
            ? "Type at least two letters."
            : stocks.isFetching || query !== text.trim()
              ? "Searching…"
              : "Nothing on NSE or BSE matches that."
      }
      error={stocks.error}
    />
  );
}
