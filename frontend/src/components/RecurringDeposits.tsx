import { PiggyBank } from "lucide-react";
import { Link } from "react-router-dom";
import { type AssetRow, assetsApi } from "../api/assets";
import { portfolioApi } from "../api/portfolio";
import { INVESTMENT, RECURRING_DEPOSITS } from "../lib/assets";
import { rupees, signedRupees, today, tone, yearlyRate } from "../lib/format";
import { assetRowsOutline, of } from "../lib/outlines";
import { AddTransaction } from "./AddTransaction";
import { DueDate } from "./DueDate";
import { useHoldingActions } from "./HoldingActions";
import { HoldingLines } from "./HoldingLines";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Performance } from "./Performance";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Empty, ErrorNote, Title } from "./ui";

const NAME = "recurring deposits";
const chosen = { kind: RECURRING_DEPOSITS };

function statusOf(item: AssetRow): { text: string; chip: string } {
  if (item.closed_on) return { text: "Closed", chip: "" };
  if (item.maturity_date && item.maturity_date <= today()) return { text: "Matured", chip: "chip-wait" };
  return { text: "Running", chip: "chip-good" };
}

/** Deposits that take the same amount every month, beside the SIPs because they are paid the same way. */
export function RecurringDeposits() {
  const deposits = usePages(["asset-rows", NAME], (page) => assetsApi.list({ ...chosen, ...page }));
  const { actions, dialogs } = useHoldingActions();
  const add = <AddTransaction start="asset" assetType={RECURRING_DEPOSITS[0]} look="plain" label="Add recurring deposit" />;
  return (
    <>
      <ErrorNote error={deposits.error} />
      <Handoff data={deposits.data} outline={of(assetRowsOutline, NAME)} error={deposits.error} what="your recurring deposits">
        {({ items, total }) =>
          total === 0 ? (
            <Empty
              icon={PiggyBank}
              title="No recurring deposit yet"
              steps={[
                "Press “Add recurring deposit” and enter the monthly amount, the rate and the dates from your receipt.",
                "Every instalment is counted by itself, and the interest is worked out for you.",
              ]}
            >
              {add}
            </Empty>
          ) : (
            <>
              <section className="card">
                <div className="section-head">
                  <Title icon={PiggyBank}>Your recurring deposits</Title>
                  {add}
                </div>
                <Table
                  rows={items}
                  rowKey={(item) => item.id}
                  columns={[
                    {
                      label: "Deposit",
                      bare: true,
                      cell: (item) => (
                        <WithLogo name={item.institution ?? item.name}>
                          <Link to={`/assets/${item.id}`}>{item.name}</Link>
                          <span className="sub">
                            {rupees(item.instalment)} every month{item.rate && `, ${yearlyRate(item.rate)}`}
                          </span>
                        </WithLogo>
                      ),
                    },
                    {
                      label: "Status",
                      cell: (item) => {
                        const { text, chip } = statusOf(item);
                        return <span className={`chip ${chip}`}>{text}</span>;
                      },
                    },
                    { label: "Next instalment", brief: "under", cell: (item) => <DueDate date={item.next_instalment} /> },
                    { label: "Paid in", kind: "number", cell: (item) => rupees(item.invested) },
                    { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
                    {
                      label: "Interest",
                      kind: "number",
                      tone: (item) => tone(item.total_gain),
                      cell: (item) => signedRupees(item.total_gain),
                    },
                    {
                      label: "Actions",
                      kind: "actions",
                      cell: (item) => actions({ asset_type: INVESTMENT, ref: item.id, name: item.name }),
                    },
                  ]}
                />
                {deposits.pager}
              </section>
              <Performance
                title="Worth against invested"
                valueName="Your deposits"
                assetType={INVESTMENT}
                load={(filter) => portfolioApi.timeline({ ...filter, ...chosen })}
                name={NAME}
              />
              <HoldingLines
                title="Value of each deposit"
                assetType={INVESTMENT}
                load={(filter) => portfolioApi.byHolding({ ...filter, ...chosen })}
                name={NAME}
              />
            </>
          )
        }
      </Handoff>
      {dialogs}
    </>
  );
}
