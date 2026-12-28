import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fundsApi } from "../api/funds";
import { portfolioApi } from "../api/portfolio";
import { FIRST_AMOUNT, type Thing } from "../lib/comparison";
import { MUTUAL_FUND } from "../lib/assets";
import { rupees } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { Combobox, type Option } from "./Combobox";
import { holdingKey } from "./HoldingsTable";

type Props = {
  /** Whether what the user owns is in the list too. */
  own: boolean;
  picked: Thing[];
  onPick: (thing: Thing) => void;
};

/** One search over what the user owns and every other mutual fund. */
export function ThingPicker({ own, picked, onPick }: Props) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const query = useDebounced(typed);
  const owned = useQuery({
    queryKey: ["owned", "", query],
    queryFn: () => portfolioApi.holdings({ state: "open", q: query }),
    placeholderData: keepPreviousData,
    enabled: own,
  });
  const funds = useQuery({
    queryKey: ["funds", query],
    queryFn: () => fundsApi.search(query),
    placeholderData: keepPreviousData,
    enabled: query.length > 1,
    staleTime: 600_000,
  });
  const isTaken = (key: string) => picked.some((thing) => thing.key === key);
  const mine = own ? (owned.data?.items ?? []) : [];
  const others = typed.length > 1 ? (funds.data?.items ?? []) : [];
  const things = new Map<string, Thing>();
  const options: Option[] = [];
  for (const item of mine) {
    const key = holdingKey(item);
    things.set(key, { key, name: item.name });
    if (!isTaken(key)) options.push({ key, title: item.name, sub: `Yours, worth ${rupees(item.value)}`, logo: { name: item.issuer ?? item.name } });
  }
  for (const fund of others) {
    const key = `${MUTUAL_FUND}:${fund.scheme_code}`;
    if (things.has(key)) continue;
    const name = fund.scheme_name ?? `Fund ${fund.scheme_code}`;
    things.set(key, { key, name, amount: FIRST_AMOUNT });
    if (!isTaken(key)) options.push({ key, title: name, sub: fund.category ?? "Mutual fund", logo: { name: fund.fund_house ?? name } });
  }
  const isBehind = query !== typed || (own && owned.isFetching) || (typed.length > 1 && funds.isFetching);
  return (
    <Combobox
      browse
      label={own ? "Add an investment or fund" : "Add any mutual fund"}
      example="e.g. parag flexi direct"
      hint={own ? "Anything you own, and every other mutual fund" : "To see what it would change"}
      text={text}
      onText={setText}
      options={isBehind && typed ? undefined : options}
      onPick={(key) => {
        onPick(things.get(String(key))!);
        setText("");
      }}
      empty={
        isBehind && typed
          ? "Searching…"
          : typed.length < 2
            ? own
              ? "Type to search all mutual funds."
              : "Type at least two letters."
            : "Nothing else matches those words."
      }
      error={(own && owned.error) || funds.error}
    />
  );
}
