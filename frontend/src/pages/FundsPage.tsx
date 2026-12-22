import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { fundsApi } from "../api/funds";
import { Empty, ErrorNote, Field } from "../components/ui";
import { longDate, price } from "../lib/format";

export function FundsPage() {
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const funds = useQuery({ queryKey: ["funds", query], queryFn: () => fundsApi.search(query), enabled: query.length > 1 });
  return (
    <>
      <header className="page-head">
        <h1>Find a fund</h1>
      </header>
      <Field label="Fund name" hint="Type any words from the name, in any order">
        {(field) => <input {...field} type="search" value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <ErrorNote error={funds.error} />
      {funds.data?.length === 0 && <Empty title="No fund matches those words" />}
      {!!funds.data?.length && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fund</th>
                <th>Category</th>
                <th className="num">Latest NAV</th>
                <th className="num">As of</th>
              </tr>
            </thead>
            <tbody>
              {funds.data.map((fund) => (
                <tr key={fund.scheme_code}>
                  <td>
                    {fund.scheme_name}
                    <span className="sub">{fund.fund_house}</span>
                  </td>
                  <td>{fund.category}</td>
                  <td className="num">{price(fund.latest_nav)}</td>
                  <td className="num">{longDate(fund.latest_nav_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
