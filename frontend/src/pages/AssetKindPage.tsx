import { useQuery } from "@tanstack/react-query";
import { Landmark, Layers, Users } from "lucide-react";
import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { type AssetKind, type AssetOverview, type AssetRow, assetsApi } from "../api/assets";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { ShareBars } from "../components/Allocation";
import { useAssetTypes } from "../components/AssetForm";
import { DueDate } from "../components/DueDate";
import { useHoldingActions } from "../components/HoldingActions";
import { HoldingLines } from "../components/HoldingLines";
import { Page } from "../components/Layout";
import { WithLogo } from "../components/Logo";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { Handoff, useKnown } from "../components/Skeleton";
import { type Column, Table } from "../components/Table";
import { Figure } from "../components/Totals";
import { Empty, ErrorNote, Fold, Title } from "../components/ui";
import { INVESTMENT, isCounted, kindOf } from "../lib/assets";
import { longDate, percent, price, rupees, signedRupees, tone, units, yearlyRate } from "../lib/format";
import { assetKindOutline, assetOverviewOutline, assetRowsOutline, of, together } from "../lib/outlines";

const PARENT = { to: "/assets", label: "Other assets" };

/** Everything of one type, such as all fixed deposits, with the figures that matter for that type. */
export function AssetKindPage() {
  const { kind = "" } = useParams();
  return <OneKind key={kind} type={kindOf(kind)} />;
}

function OneKind({ type }: { type: string }) {
  const chosen = { kind: [type] };
  const types = useAssetTypes();
  const overview = useQuery({ queryKey: ["asset-overview", chosen], queryFn: () => assetsApi.overview(chosen) });
  const kind = types.data?.find((item) => item.key === type);
  const data = useMemo(() => kind && overview.data && { kind, overview: overview.data }, [kind, overview.data]);
  const outline = useMemo(() => together({ kind: assetKindOutline(type), overview: of(assetOverviewOutline, type) }), [type]);
  const known = useKnown(data, outline);
  const error = types.error ?? overview.error;
  if (types.data && !kind) {
    return (
      <Page title="Other assets" parent={PARENT}>
        <Empty icon={Landmark} title="There is no such type of asset">
          <p>The address may be mistyped. Everything you own is on the page of all other assets.</p>
          <Link to={PARENT.to}>See all other assets</Link>
        </Empty>
      </Page>
    );
  }
  const { short, about, retired } = known.kind;
  return (
    <Page
      title={short}
      lead={about}
      parent={PARENT}
      waiting={!data && !error && "Other assets"}
      actions={retired ? undefined : <AddTransaction start="asset" assetType={type} />}
    >
      <ErrorNote error={error} />
      <Handoff data={data} outline={outline} error={error} what="your assets">
        {({ kind, overview }) =>
          overview.kinds.length ? (
            <>
              <Figures kind={kind} data={overview} />
              <Rows kind={kind} />
              <div className={overview.contributions.length ? "split" : undefined}>
                <Performance
                  title="Worth against invested"
                  valueName={kind.short}
                  assetType={INVESTMENT}
                  load={(filter) => portfolioApi.timeline({ ...filter, ...chosen })}
                  name={type}
                />
                {overview.contributions.length > 0 && <PaidBy contributions={overview.contributions} />}
              </div>
              <HoldingLines
                title="Value of each one"
                assetType={INVESTMENT}
                load={(filter) => portfolioApi.byHolding({ ...filter, ...chosen })}
                name={type}
              />
              {kind.rates.length > 0 && <Rates kind={kind} />}
            </>
          ) : (
            <Empty
              icon={Landmark}
              title={`${kind.short}: nothing added yet`}
              steps={["Press “Add asset” at the top.", "Enter what your receipt or passbook says.", "See here what it is worth every day."]}
            />
          )
        }
      </Handoff>
    </Page>
  );
}

/** Interest is all these can earn. The price of the others moves too. */
const earnsInterest = (kind: AssetKind) => ["DEPOSIT", "RECURRING", "ACCOUNT"].includes(kind.method);
const isPaidIn = (kind: AssetKind) => kind.method === "RECURRING" || kind.method === "ACCOUNT";

/** The main figures. Which ones there are depends on what the type is about. */
function Figures({ kind, data }: { kind: AssetKind; data: AssetOverview }) {
  const { totals, next_payout: payout } = data;
  const [next] = data.maturities;
  const held = Number(data.units);
  const room = Number(data.yearly_limit) - Number(data.paid_this_year);
  const lead = data.count ? `${data.count} held now` : "Nothing held now";
  return (
    <dl className="stats">
      <Figure name="Worth now" note={lead}>
        {rupees(totals.value)}
      </Figure>
      <Figure name={isPaidIn(kind) ? "Paid in" : "Invested"}>{rupees(totals.invested)}</Figure>
      <Figure name={earnsInterest(kind) ? "Interest earned" : "Total gain"} tone={tone(totals.total_gain)}>
        {signedRupees(totals.total_gain)} <small>{percent(totals.gain_ratio)}</small>
      </Figure>
      {data.average_rate !== null ? (
        <Figure name={data.count > 1 ? "Average rate" : "Interest rate"} note="A year">
          {yearlyRate(data.average_rate)}
        </Figure>
      ) : (
        <Figure name="Yearly return" tone={tone(totals.yearly_return)}>
          {percent(totals.yearly_return)}
        </Figure>
      )}
      {isCounted(kind) && held > 0 && (
        <Figure name="You hold" note={`${rupees(Number(totals.value) / held)} a ${kind.unit} on average`}>
          {`${units(held)} ${kind.unit}s`}
        </Figure>
      )}
      {Number(data.instalments) > 0 && (
        <Figure name="Every month" note={`Next on ${longDate(data.next_instalment)}`}>
          {rupees(data.instalments)}
        </Figure>
      )}
      {kind.method === "ACCOUNT" && (
        <Figure
          name="Paid in this financial year"
          note={
            data.yearly_limit === null
              ? `Since ${longDate(data.year_start)}`
              : room > 0
                ? `${rupees(room)} more is allowed until 31 March`
                : `The limit of ${rupees(data.yearly_limit)} is reached`
          }
        >
          {rupees(data.paid_this_year)}
        </Figure>
      )}
      <Figure
        name={earnsInterest(kind) ? "Interest this financial year" : "Gain this financial year"}
        tone={tone(data.earned_this_year)}
        note={`Since ${longDate(data.year_start)}`}
      >
        {signedRupees(data.earned_this_year)}
      </Figure>
      {data.maturity_value !== null && (
        <Figure name="At maturity" note={next && `${data.count > 1 ? "First" : "Matures"} on ${longDate(next.on)}`}>
          {rupees(data.maturity_value)}
        </Figure>
      )}
      {payout && (
        <Figure name="Next interest" note={`On ${longDate(payout.on)}`}>
          {rupees(payout.amount)}
        </Figure>
      )}
      {Number(totals.income) > 0 && (
        <Figure name={kind.method === "VALUE" ? "Income received" : "Interest received"}>{rupees(totals.income)}</Figure>
      )}
    </dl>
  );
}

/** Answers that tell two of the same type apart, such as the purity of gold. */
const TELLING = ["purity", "form", "tier", "scheme", "aif_category", "credit_rating", "series", "child"];

function detailsOf(kind: AssetKind, item: AssetRow): string {
  const answers = TELLING.flatMap((name) => {
    const field = kind.fields.find((field) => field.name === name);
    const value = item.values[name];
    return field && value ? (field.options.find((option) => option.value === value)?.label ?? value) : [];
  });
  return [item.institution, ...answers].filter((text) => text && !item.name.includes(text)).join(", ");
}

const MANY = 7; // columns that need the whole width of a large screen

/** One row for each, with the columns that say something for this type. */
function Rows({ kind }: { kind: AssetKind }) {
  const rows = usePages(["asset-rows", kind.key], (page) => assetsApi.list({ kind: [kind.key], ...page }));
  const { actions, dialogs } = useHoldingActions();
  if (rows.error) return <ErrorNote error={rows.error} />;
  const { method } = kind;
  const unit = kind.unit ?? "unit";
  return (
    <Handoff data={rows.data} outline={of(assetRowsOutline, kind.key)}>
      {({ items }) => {
        const some = (has: (item: AssetRow) => unknown) => items.some(has);
        const columns: (Column<AssetRow> | false)[] = [
          {
            label: "Name",
            bare: true,
            cell: (item) => (
              <WithLogo name={item.institution ?? item.name}>
                <Link to={`/assets/${item.id}`}>{item.name}</Link>
                <span className="sub">{item.closed_on ? `Closed on ${longDate(item.closed_on)}` : detailsOf(kind, item)}</span>
              </WithLogo>
            ),
          },
          method === "RECURRING" && { label: "Every month", kind: "number", cell: (item) => rupees(item.instalment) },
          method === "UNITS" && { label: "You hold", kind: "number", cell: (item) => `${units(item.units)} ${unit}s` },
          method === "UNITS" && {
            label: "Latest price",
            kind: "number",
            cell: (item) => (
              <>
                {price(item.price)}
                <span className="sub">{item.price_is_estimate ? "Estimated" : longDate(item.price_date)}</span>
              </>
            ),
          },
          some((item) => item.rate) && { label: "Rate", kind: "number", cell: (item) => yearlyRate(item.rate) },
          method === "DEPOSIT" && { label: "Opened", cell: (item) => longDate(item.start_date) },
          method === "RECURRING" && { label: "Next instalment", cell: (item) => longDate(item.next_instalment) },
          { label: isPaidIn(kind) ? "Paid in" : "Invested", kind: "number", cell: (item) => rupees(item.invested) },
          method === "ACCOUNT" && { label: "Paid in this year", kind: "number", cell: (item) => rupees(item.paid_this_year) },
          method === "VALUE" && {
            label: "Last valued",
            cell: (item) => (item.valued_on ? longDate(item.valued_on) : "Never"),
          },
          { label: "Worth now", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
          !earnsInterest(kind) && {
            label: "Gain",
            brief: "under",
            kind: "number",
            tone: (item) => tone(item.total_gain),
            cell: (item) => (
              <>
                {signedRupees(item.total_gain)}
                <span className={`sub ${tone(item.total_gain)}`}>{percent(item.gain_ratio)}</span>
              </>
            ),
          },
          some((item) => item.maturity_date) && {
            label: "Matures",
            brief: earnsInterest(kind) ? "under" : undefined,
            cell: (item) => (item.closed_on ? "–" : <DueDate date={item.maturity_date} verb="Matures" />),
          },
          earnsInterest(kind) &&
            some((item) => item.maturity_value) && {
              label: "At maturity",
              kind: "number",
              cell: (item) => (item.closed_on ? "–" : rupees(item.maturity_value)),
            },
          { label: "Actions", kind: "actions", cell: (item) => actions({ asset_type: INVESTMENT, ref: item.id, name: item.name }) },
        ];
        return (
          <section className="card">
            <Title icon={Layers}>Each one</Title>
            {dialogs}
            <Table
              size={columns.filter(Boolean).length > MANY ? "large" : "medium"}
              rows={items}
              rowKey={(item) => item.id}
              columns={columns}
            />
            {rows.pager}
          </section>
        );
      }}
    </Handoff>
  );
}

/** Such as the user's own share and the employer's. */
function PaidBy({ contributions }: { contributions: AssetOverview["contributions"] }) {
  const whole = contributions.reduce((sum, item) => sum + Number(item.amount), 0);
  return (
    <section className="card">
      <Title icon={Users}>Who paid in</Title>
      <ShareBars slices={contributions.map(({ name, amount }) => ({ name, value: amount, share: String(Number(amount) / whole) }))} />
    </section>
  );
}

const NEWEST = 12;

/** The rates the government or EPFO declared for this type. */
function Rates({ kind }: { kind: AssetKind }) {
  const newest = kind.rates.slice(-NEWEST).reverse();
  return (
    <Fold
      card
      title="Official interest rates"
      summary={`${yearlyRate(newest[0].rate)} since ${longDate(newest[0].since)}`}
      remember="rates"
    >
      <Table
        size="small"
        rows={newest}
        rowKey={(item) => item.since}
        columns={[
          { label: "Since", cell: (item) => longDate(item.since), bare: true },
          { label: "Rate a year", cell: (item) => yearlyRate(item.rate), kind: "number" },
        ]}
      />
    </Fold>
  );
}
