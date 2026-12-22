import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { type Fund, fundsApi } from "../api/funds";
import { longDate, price } from "../lib/format";
import { Button, ErrorNote, Field } from "./ui";

export type PickedFund = { scheme_code: number; scheme_name: string | null };

type Props = { value: PickedFund | null; onChange: (fund: PickedFund | null) => void };

export function FundPicker({ value, onChange }: Props) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const funds = useQuery({ queryKey: ["funds", query], queryFn: () => fundsApi.search(query), enabled: !value && query.length > 1 });

  if (value) {
    return (
      <div className="field">
        <span className="field-label">Fund</span>
        <div className="picked">
          <span>{value.scheme_name}</span>
          <Button kind="quiet" onClick={() => onChange(null)}>
            Change fund
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="picker">
      <Field label="Fund" hint="Type any words from the name, such as “parag flexi direct growth”">
        {(field) => <input {...field} type="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <ErrorNote error={funds.error} />
      {funds.data?.length === 0 && <p className="hint">No fund matches those words.</p>}
      {!!funds.data?.length && (
        <ul className="options">
          {funds.data.map((fund: Fund) => (
            <li key={fund.scheme_code}>
              <button type="button" onClick={() => onChange(fund)}>
                {fund.scheme_name}
                <span className="sub">
                  NAV {price(fund.latest_nav)} on {longDate(fund.latest_nav_date)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
