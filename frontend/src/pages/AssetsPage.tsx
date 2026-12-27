import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, Landmark, Shapes } from "lucide-react";
import { Link } from "react-router-dom";
import { type AssetOverview, assetsApi } from "../api/assets";
import { type Chosen, portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { Allocation } from "../components/Allocation";
import { Choose, ChooseMany } from "../components/Choose";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Figure, Totals } from "../components/Totals";
import { EventDate, EventName } from "../components/Upcoming";
import { Button, Empty, ErrorNote, Field, Title } from "../components/ui";
import { INVESTMENT, kindLink } from "../lib/assets";
import { longDate, percent, rupees, share, signedRupees, tone, yearlyRate } from "../lib/format";
import { assetOverviewOutline } from "../lib/outlines";
import { useOwnedKinds } from "../lib/ownedKinds";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";

type State = "all" | "open" | "closed";

const STATES = [
  { value: "all", label: "Held now and closed" },
  { value: "open", label: "Only held now" },
  { value: "closed", label: "Only closed or sold" },
] as const;

const SPLITS = [
  { value: "category", label: "Type" },
  { value: "issuer", label: "Held at" },
  { value: "holding", label: "Each one" },
] as const;

/** Everything that is not a fund, stock or ETF, together. Each type has a page of its own as well. */
export function AssetsPage() {
  const [kinds, setKinds] = useKept<string[]>("kinds", []);
  const [places, setPlaces] = useKept<string[]>("places", []);
  const [state, setState] = useKept<State>("state", "all");
  const owned = useOwnedKinds();
  const chosen: Chosen = { kind: kinds, place: places, state: state === "all" ? undefined : state };
  const isFiltered = kinds.length > 0 || places.length > 0 || state !== "all";
  const overview = useQuery({
    queryKey: ["asset-overview", chosen],
    queryFn: () => assetsApi.overview(chosen),
    placeholderData: keepPreviousData,
  });
  const clear = () => {
    setKinds([]);
    setPlaces([]);
    setState("all");
  };
  return (
    <Page
      title="Other assets"
      lead="Deposits, provident funds, bonds, gold and everything else you own."
      actions={<AddTransaction start="asset" />}
    >
      <ErrorNote error={overview.error} />
      <Handoff data={overview.data} outline={assetOverviewOutline} error={overview.error} what="your assets">
        {(data) =>
          !data.kinds.length && !isFiltered ? (
            <Empty
              icon={Landmark}
              title="Add deposits, provident funds, bonds, gold and more"
              steps={[
                "Press “Add asset” and pick one of 48 types, such as fixed deposit, PPF or gold coin.",
                "Enter what your receipt or passbook says. Interest is worked out from the rate and the dates.",
                "Each type you add gets its own page in the menu, and this page adds them all up.",
              ]}
            />
          ) : (
            <>
              <div className="toolbar">
                {owned.kinds.length > 1 && (
                  <Field label="Type">
                    {(field) => (
                      <ChooseMany
                        {...field}
                        all="All types"
                        values={kinds}
                        choices={owned.kinds.map(({ key, name }) => ({ value: key, label: name }))}
                        onChange={setKinds}
                      />
                    )}
                  </Field>
                )}
                {data.places.length > 1 && (
                  <Field label="Held at">
                    {(field) => (
                      <ChooseMany
                        {...field}
                        all="All places"
                        values={places}
                        choices={data.places.map((name) => ({ value: name, label: name }))}
                        onChange={setPlaces}
                      />
                    )}
                  </Field>
                )}
                {data.closed > 0 && (
                  <Field label="Status">{(field) => <Choose {...field} value={state} choices={STATES} onChange={setState} />}</Field>
                )}
                {isFiltered && <Button onClick={clear}>Clear filters</Button>}
              </div>
              {data.kinds.length ? (
                <Combined data={data} chosen={chosen} />
              ) : (
                <Empty icon={Shapes} title="Nothing you own matches these filters">
                  <p>Choose another type, place or status, or clear the filters to see everything.</p>
                </Empty>
              )}
            </>
          )
        }
      </Handoff>
    </Page>
  );
}

function Combined({ data, chosen }: { data: AssetOverview; chosen: Chosen }) {
  const name = JSON.stringify(chosen); // tells the data of one choice from another
  const [next] = data.maturities;
  return (
    <>
      <Totals totals={data.totals} note={`Across ${counted(data.count, "asset")}`}>
        <Figure name="Gain this financial year" tone={tone(data.earned_this_year)} note={<>Since {longDate(data.year_start)}</>}>
          {signedRupees(data.earned_this_year)}
        </Figure>
        {data.average_rate !== null && (
          <Figure name="Average interest rate" note="Of what earns interest">
            {yearlyRate(data.average_rate)}
          </Figure>
        )}
        {next && (
          <Figure name="Maturing in 12 months" note={`Next on ${longDate(next.on)}`}>
            {rupees(data.maturing_soon)}
          </Figure>
        )}
      </Totals>
      <div className="split">
        <Performance
          title="Worth against invested"
          valueName="Your assets"
          assetType={INVESTMENT}
          load={(filter) => portfolioApi.timeline({ ...filter, ...chosen })}
          name={name}
        />
        <Allocation
          title="Where it is"
          start="category"
          groups={SPLITS}
          ring
          load={() => portfolioApi.allocation({ asset_type: INVESTMENT, ...chosen })}
          name={name}
        />
      </div>
      <div className={next ? "split" : undefined}>
        <section className="card">
          <Title icon={Shapes}>By type</Title>
          <Table
            size="small"
            rows={data.kinds}
            rowKey={(item) => item.key}
            columns={[
              {
                label: "Type",
                bare: true,
                cell: (item) => (
                  <>
                    <Link to={kindLink(item.key)}>{item.name}</Link>
                    <span className="sub">{item.count ? `${item.count} held now` : "All closed or sold"}</span>
                  </>
                ),
              },
              { label: "Invested", kind: "number", cell: (item) => rupees(item.invested) },
              { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
              {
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
              { label: "Share", kind: "number", cell: (item) => share(item.share) },
            ]}
          />
        </section>
        {next && (
          <section className="card">
            <Title icon={CalendarClock}>Maturing next</Title>
            <ul className="coming">
              {data.maturities.map((item) => (
                <li key={item.ref}>
                  <div>
                    <EventName item={item} detail={item.amount === null ? item.detail : rupees(item.amount)} />
                  </div>
                  <div>
                    <EventDate item={item} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <section className="card">
        <HoldingsTable assetType={INVESTMENT} load={(filter) => portfolioApi.holdings({ ...filter, ...chosen })} name={name} chosenAbove />
      </section>
      <HoldingLines
        title="Value of each asset"
        assetType={INVESTMENT}
        load={(filter) => portfolioApi.byHolding({ ...filter, ...chosen })}
        name={name}
      />
    </>
  );
}
