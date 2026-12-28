import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FlaskConical, Scale } from "lucide-react";
import { type Diversity, portfolioApi } from "../api/portfolio";
import { MUTUAL_FUND } from "../lib/assets";
import { type Comparison, EVERYTHING, FIRST_AMOUNT, toFilter } from "../lib/comparison";
import { share } from "../lib/format";
import { diversityOutline } from "../lib/outlines";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { FundPicker, type PickedFund } from "./FundPicker";
import { NumberInput } from "./NumberInput";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Button, Empty, ErrorNote, Field, Title } from "./ui";

type Row = { name: string; now: number | null; then: number | null; say: (value: number) => string };

const points = (value: number) => String(value);
const whole = (value: number) => Math.round(value).toLocaleString("en-IN");

function rowsOf(now: Diversity, then: Diversity): Row[] {
  const names = new Map([...now.parts, ...then.parts].map((part) => [part.key, part.name]));
  const scoreOf = (data: Diversity, key: string) => data.parts.find((part) => part.key === key)?.score ?? null;
  return [
    { name: "Diversity score", now: now.score, then: then.score, say: points },
    ...[...names].map(([key, name]) => ({ name, now: scoreOf(now, key), then: scoreOf(then, key), say: points })),
    { name: "Companies", now: now.company_count, then: then.company_count, say: whole },
    { name: "Average overlap", now: now.average_overlap, then: then.average_overlap, say: share },
    { name: "Largest company", now: Number(now.largest[0]?.share ?? 0), then: Number(then.largest[0]?.share ?? 0), say: share },
  ];
}

function change({ now, then, say }: Row): string {
  if (now === null || then === null) return "–";
  const difference = then - now;
  if (say(Math.abs(difference)) === say(0)) return "Same";
  return `${difference > 0 ? "+" : "−"}${say(Math.abs(difference))}`;
}

/** What putting money in one more fund would do to the spread of the whole portfolio. */
export function WhatIf({ onReport }: { onReport: (comparison: Comparison) => void }) {
  const [fund, setFund] = useKept<PickedFund | null>("what-if fund", null);
  const [amount, setAmount] = useKept("what-if amount", FIRST_AMOUNT);
  const settled = useDebounced(amount);
  const trying = (rupees: string): Comparison => ({
    ...EVERYTHING,
    things: fund ? [{ key: `${MUTUAL_FUND}:${fund.scheme_code}`, name: fund.scheme_name ?? "This fund", amount: rupees }] : [],
  });
  const filter = toFilter(trying(settled));
  const isReady = !!filter.fund;
  const now = useQuery({ queryKey: ["diversity", {}], queryFn: () => portfolioApi.diversity({}) });
  const then = useQuery({
    queryKey: ["diversity", filter],
    queryFn: () => portfolioApi.diversity(filter),
    enabled: isReady,
    placeholderData: keepPreviousData,
  });
  const both = isReady && now.data && then.data ? { now: now.data, then: then.data } : undefined;
  const isUnknown = both?.then.items.some((item) => item.key === `${MUTUAL_FUND}:${fund?.scheme_code}` && !item.is_known);
  return (
    <>
      <section className="card">
        <Title icon={FlaskConical}>Put money in a fund, only to try it</Title>
        <div className="choose-things">
          <FundPicker value={fund} onChange={setFund} />
          <Field label="Amount (₹)" hint="Nothing is bought or saved">
            {(field) => (
              <NumberInput
                {...field}
                money
                required
                min="1"
                max="999999999999"
                placeholder="e.g. 50,000"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            )}
          </Field>
        </div>
      </section>
      <ErrorNote error={now.error ?? then.error} />
      {isReady ? (
        <Handoff
          data={both}
          outline={{
            ...diversityOutline,
            name: "what if",
            measure: ({ then }) => diversityOutline.measure(then),
            make: (shape) => ({ now: diversityOutline.make(shape), then: diversityOutline.make(shape) }),
          }}
          error={now.error ?? then.error}
          what="the comparison"
        >
          {({ now, then }) => (
            <section className="card">
              <div className="section-head">
                <Title icon={Scale}>Your whole portfolio, before and after</Title>
                <Button onClick={() => onReport(trying(amount))}>Open the full report</Button>
              </div>
              <Table
                size="small"
                rows={rowsOf(now, then)}
                rowKey={(row) => row.name}
                columns={[
                  { label: "What", bare: true, cell: (row) => row.name },
                  { label: "Now", kind: "number", cell: (row) => (row.now === null ? "–" : row.say(row.now)) },
                  { label: "With this fund", kind: "number", cell: (row) => (row.then === null ? "–" : row.say(row.then)) },
                  { label: "Change", kind: "number", cell: change },
                ]}
              />
              <p className="hint">
                {isUnknown && "The companies inside this fund are not known, so it counts only by kind. "}
                This shows what would change. It is not a suggestion to buy.
              </p>
            </section>
          )}
        </Handoff>
      ) : (
        <Empty icon={FlaskConical} title="See what one more fund would change">
          <p>Pick any mutual fund and an amount. You then see your diversity score before and after, side by side.</p>
        </Empty>
      )}
    </>
  );
}
