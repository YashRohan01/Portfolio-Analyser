import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type Fund, fundsApi } from "../api/funds";
import { longDate, price } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { Combobox } from "./Combobox";

export type PickedFund = { scheme_code: number; scheme_name: string | null } & Partial<Fund>;

type Props = { value: PickedFund | null; onChange: (fund: PickedFund | null) => void };

const navOf = (fund: PickedFund) => (fund.latest_nav ? `NAV ${price(fund.latest_nav)} on ${longDate(fund.latest_nav_date)}` : null);

/** AMFI leaves the plan out of some names. Those get their code too, to check against a statement. */
const details = (fund: PickedFund) =>
  [navOf(fund), fund.plan_is_worked_out && `plan worked out from its NAV, code ${fund.scheme_code}`].filter(Boolean).join(", ");

export function FundPicker({ value, onChange }: Props) {
  const [text, setText] = useState("");
  const query = useDebounced(text.trim());
  const enabled = !value && query.length > 1;
  const funds = useQuery({
    queryKey: ["funds", query],
    queryFn: () => fundsApi.search(query),
    select: (page) => page.items,
    enabled,
    placeholderData: keepPreviousData, // the list stays until the new one is there
    staleTime: 600_000,
  });
  const options = enabled || (!value && text.trim().length > 1) ? funds.data : undefined;
  return (
    <Combobox
      required
      missing={value ? undefined : "Search for the fund and pick it from the list."}
      label="Fund"
      example="e.g. parag flexi direct"
      hint={(value && details(value)) || "Type any words from its name"}
      text={value ? (value.scheme_name ?? "") : text}
      onText={(next) => {
        setText(next);
        if (value) onChange(null);
      }}
      options={options?.map((fund) => ({
        key: fund.scheme_code,
        title: fund.scheme_name ?? "",
        sub: details(fund),
        logo: { name: fund.fund_house ?? fund.scheme_name ?? "Fund" },
      }))}
      onPick={(key) => onChange(funds.data!.find((fund) => fund.scheme_code === key)!)}
      empty={
        value
          ? "Type to look for another fund."
          : text.trim().length < 2
            ? "Type at least two letters."
            : funds.isFetching || query !== text.trim()
              ? "Searching…"
              : "No fund matches those words."
      }
      error={funds.error}
    />
  );
}
