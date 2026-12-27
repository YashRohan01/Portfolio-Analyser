import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { assetsApi } from "../api/assets";
import { ApiError } from "../api/client";
import { type Holding, portfolioApi } from "../api/portfolio";
import { stocksApi } from "../api/stocks";
import { INVESTMENT } from "../lib/assets";
import { rupees, units } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { Combobox } from "./Combobox";

type Held = { units: string | null; value: string };

const KINDS = {
  fund: {
    assetType: "MUTUAL_FUND",
    label: "Fund",
    many: "mutual funds",
    example: "e.g. parag flexi direct",
    unit: "units",
    load: (ref: string): Promise<Held> => portfolioApi.fund(ref),
  },
  stock: {
    assetType: "STOCK",
    label: "Stock or ETF",
    many: "stocks or ETFs",
    example: "e.g. Infosys or INFY",
    unit: "shares",
    load: (ref: string): Promise<Held> => stocksApi.holding(ref),
  },
  asset: {
    assetType: INVESTMENT,
    label: "Asset",
    many: "other assets",
    example: "e.g. gold or fixed deposit",
    unit: null, // grams of one, bonds of the other
    load: (ref: string): Promise<Held> => assetsApi.get(ref),
  },
};

export type Owned = { ref: string; name: string };

type Props = {
  kind: keyof typeof KINDS;
  value: Owned | null;
  onChange: (owned: Holding | null) => void;
  /** The one that a saved sale is about. It may be fully sold by now. */
  saved?: string;
};

/** For a sale: a list of what the user owns, because nothing else can be sold. */
export function OwnedPicker({ kind, value, onChange, saved }: Props) {
  const { assetType, label, many, example, unit, load } = KINDS[kind];
  const [text, setText] = useState("");
  const typed = value ? "" : text.trim();
  const query = useDebounced(typed);
  const owned = useQuery({
    queryKey: ["owned", assetType, query],
    queryFn: () => portfolioApi.holdings({ asset_type: assetType, state: "open", q: query }),
    placeholderData: keepPreviousData,
  });
  // What was chosen before, as a purchase or by the page the form was opened on, may not be owned
  const held = useQuery({
    queryKey: ["held", assetType, value?.ref],
    queryFn: () => load(value!.ref),
    enabled: !!value && value.ref !== saved,
    retry: false,
  });
  const isGone = held.error instanceof ApiError && held.error.status === 404;
  const isOwned = !isGone && !(held.data && !Number(held.data.value) && !Number(held.data.units));

  const hasNone = owned.data?.held === 0;
  const isBehind = query !== typed || owned.isPlaceholderData || owned.isPending;
  const none = `You don't own any ${many}, so there is nothing to sell. Add a purchase first.`;
  const describe = (item: Held, before?: string | null) =>
    [unit ? `${units(item.units)} ${unit}` : before, `worth ${rupees(item.value)}`].filter(Boolean).join(", ");
  const missing = hasNone && !value ? none : value ? undefined : "Pick what you sold from the list of what you own.";
  const notOwned = hasNone ? none : `You don't own this, so you can't sell it. Pick one of the ${many} you own.`;

  return (
    <Combobox
      browse
      required
      label={label}
      example={example}
      hint={
        value && held.data
          ? `You own ${describe(held.data, held.data.units && units(held.data.units))}`
          : `Only the ${many} you own can be sold`
      }
      check={isOwned ? undefined : notOwned}
      missing={isOwned ? missing : notOwned}
      text={value ? value.name : text}
      onText={(next) => {
        setText(next);
        if (value) onChange(null);
      }}
      options={
        isBehind && typed
          ? undefined
          : owned.data?.items.map((item) => ({
              key: item.ref,
              title: item.name,
              sub: describe(item, item.category),
              logo: { name: item.issuer ?? item.name },
            }))
      }
      chosen={value?.ref}
      onPick={(key) => {
        setText("");
        onChange(owned.data!.items.find((item) => item.ref === key)!);
      }}
      warn={hasNone || !isBehind}
      empty={hasNone ? none : isBehind ? "Searching…" : `None of the ${many} you own match those words.`}
      error={owned.error}
    />
  );
}
