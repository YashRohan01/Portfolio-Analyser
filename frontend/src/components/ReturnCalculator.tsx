import { Calculator } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { WhatIf, WhatIfInput } from "../api/market";
import { longDate, percent, rupees, signedRupees, tone } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { whatIfOutline } from "../lib/outlines";
import { Segments } from "./Segments";
import { Handoff } from "./Skeleton";
import { ErrorNote, Field, Title } from "./ui";
import { NumberInput } from "./NumberInput";

const YEARS = ["1", "3", "5", "10"].map((value) => ({ value, label: value === "1" ? "1 year" : `${value} years` }));
const WAYS = [
  { value: "monthly", label: "Every month" },
  { value: "once", label: "Once" },
] as const;

type Props = { of: string; load: (input: WhatIfInput) => Promise<WhatIf> };

/** What money put in some years ago would be worth today. */
export function ReturnCalculator({ of, load }: Props) {
  const [amount, setAmount] = useState("5000");
  const [years, setYears] = useState("3");
  const [way, setWay] = useState<"monthly" | "once">("monthly");
  const settled = useDebounced(amount);
  const input = { amount: settled, years: Number(years), monthly: way === "monthly" };
  const result = useQuery({
    queryKey: ["what-if", of, input],
    queryFn: () => load(input),
    enabled: Number(settled) >= 1,
    placeholderData: keepPreviousData,
    staleTime: 600_000,
    retry: false,
  });
  return (
    <section className="card">
      <Title icon={Calculator}>If you had invested</Title>
      <div className="toolbar">
        <Segments label="How often" options={WAYS} value={way} onChange={setWay} />
        <Segments label="How long ago" options={YEARS} value={years} onChange={setYears} />
      </div>
      <div className="narrow">
        <Field label={way === "monthly" ? "Amount each month (₹)" : "Amount (₹)"}>
          {(field) => (
            <NumberInput
              {...field}
              money
              placeholder="e.g. 5000"
              min="1"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
      </div>
      <ErrorNote error={result.error} />
      {!result.error && (Number(settled) >= 1 || result.data) && (
        <Handoff data={result.data} outline={whatIfOutline}>
          {(data) => {
            const gain = Number(data.value) - Number(data.invested);
            return (
              <>
                <dl className="totals" aria-live="polite">
                  <div className="lead">
                    <dt>Worth today</dt>
                    <dd>{rupees(data.value)}</dd>
                  </div>
                  <div>
                    <dt>Put in</dt>
                    <dd>{rupees(data.invested)}</dd>
                  </div>
                  <div>
                    <dt>Gain</dt>
                    <dd className={tone(gain)}>{signedRupees(gain)}</dd>
                  </div>
                  <div>
                    <dt>Yearly return</dt>
                    <dd className={tone(data.yearly)}>{percent(data.yearly)}</dd>
                  </div>
                </dl>
                <p className="hint">
                  From {longDate(data.since)} until today, before charges and tax. The past says little about the future.
                </p>
              </>
            );
          }}
        </Handoff>
      )}
    </section>
  );
}
