import { ChartCandlestick, ChartPie, Landmark, type LucideIcon, Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { type Fund, fundsApi } from "../api/funds";
import { portfolioApi } from "../api/portfolio";
import { stocksApi } from "../api/stocks";
import { Page } from "../components/Layout";
import { WithLogo } from "../components/Logo";
import { usePages } from "../components/Pager";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Empty, ErrorNote, Field, Title } from "../components/ui";
import { longDate, price } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { type Found, foundFund, foundHolding, foundHouse, foundStock, houseName } from "../lib/useFound";
import { foundOutline } from "../lib/outlines";

/** Everything that matches the words, a page at a time. */
export function SearchPage() {
  const [params] = useSearchParams();
  const query = (params.get("q") ?? "").trim();
  const house = params.get("house");
  if (house) {
    return (
      <Page title={houseName(house)} lead={`Every fund of ${house}.`}>
        <HouseFunds key={house} house={house} />
      </Page>
    );
  }
  if (query.length < 2) {
    return (
      <Page title="Search">
        <Empty title="Look for a fund, stock or ETF">
          <p>Use the search at the top. Two letters are enough.</p>
        </Empty>
      </Page>
    );
  }
  return (
    <Page title={`Results for “${query}”`}>
      <Results key={query} query={query} />
    </Page>
  );
}

const withNav = (fund: Fund) => ({ ...foundFund(fund), nav: `${price(fund.latest_nav)} on ${longDate(fund.latest_nav_date)}` });

function HouseFunds({ house }: { house: string }) {
  const [text, setText] = useState("");
  const words = useDebounced(text.trim());
  const query = words.length > 1 ? words : "";
  const funds = usePages(["find-all", "house", house, query], (page) => fundsApi.search(query, { house, ...page }));
  return (
    <>
      <div className="toolbar">
        <Field label="Search in these funds">
          {(field) => (
            <input {...field} type="search" placeholder="e.g. small cap" value={text} onChange={(event) => setText(event.target.value)} />
          )}
        </Field>
      </div>
      {funds.data?.total === 0 && <p className="hint">None of its funds match those words. Try fewer of them.</p>}
      <Group
        icon={ChartPie}
        title="Mutual funds"
        outline={foundOutline(house, query, 30, true)}
        items={funds.data?.items.map((fund) => ({ ...withNav(fund), sub: fund.category ?? "Mutual fund" }))}
        count={funds.data?.total}
        error={funds.error}
        pager={funds.pager}
      />
    </>
  );
}

function Results({ query }: { query: string }) {
  const keep = { staleTime: 600_000, retry: false };
  const mine = usePages(["find-all", "mine", query], (page) => portfolioApi.holdings({ q: query, ...page }));
  const funds = usePages(["find-all", "funds", query], (page) => fundsApi.search(query, page), keep);
  const stocks = useQuery({ queryKey: ["stock-search", query], queryFn: () => stocksApi.search(query), ...keep });
  const houses = useQuery({ queryKey: ["find", "houses", query], queryFn: () => fundsApi.houses(query), ...keep });
  const none = mine.data?.total === 0 && funds.data?.total === 0 && stocks.data?.length === 0;
  return (
    <>
      {none && (
        <Empty title="Nothing matches those words">
          <p>
            Check the spelling, or try fewer words. Funds are found by any words of their name, such as “parag flexi”. Stocks and ETFs are
            found by company name or symbol, such as “TCS”.
          </p>
        </Empty>
      )}
      <Group
        icon={Landmark}
        title="Fund house"
        outline={foundOutline("houses", query, 0, false)}
        items={houses.data?.map(foundHouse)}
        error={houses.error}
      />
      <Group
        icon={Wallet}
        title="You hold"
        outline={foundOutline("mine", query, 0, false)}
        items={mine.data?.items.map((item) => foundHolding(item, stocks.data))}
        error={mine.error}
        pager={mine.pager}
      />
      <Group
        icon={ChartCandlestick}
        title="Stocks and ETFs"
        outline={foundOutline("stocks", query, 2, false)}
        items={stocks.data?.map(foundStock)}
        error={stocks.error}
      />
      <Group
        icon={ChartPie}
        title="Mutual funds"
        outline={foundOutline("funds", query, 5, true)}
        items={funds.data?.items.map(withNav)}
        count={funds.data?.total}
        error={funds.error}
        pager={funds.pager}
      />
    </>
  );
}

type GroupProps = {
  icon: LucideIcon;
  title: string;
  outline: ReturnType<typeof foundOutline>;
  items: (Found & { nav?: string })[] | undefined;
  count?: number;
  error: unknown;
  pager?: ReactNode;
};

function Group({ icon, title, outline, items, count, error, pager }: GroupProps) {
  if (error && !items) {
    return (
      <section className="card">
        <Title icon={icon}>{title}</Title>
        <ErrorNote error={error} />
      </section>
    );
  }
  return (
    <Handoff data={items && { items, total: count ?? items.length }} outline={outline}>
      {({ items }) =>
        items.length > 0 && (
          <section className="card">
            <div className="section-head">
              <Title icon={icon}>{title}</Title>
              {!!count && <span className="hint">{count === 1 ? "1 match" : `${count} matches`}</span>}
            </div>
            <ErrorNote error={error} />
            <Table
              size="small"
              rows={items}
              rowKey={(item) => item.to}
              columns={[
                {
                  label: "Name",
                  cell: (item) => (
                    <WithLogo {...item.logo}>
                      <Link to={item.to}>{item.title}</Link>
                      <span className="sub">{item.sub}</span>
                    </WithLogo>
                  ),
                  bare: true,
                },
                items.some((item) => item.nav) && { label: "Latest NAV", cell: (item) => item.nav, kind: "code" },
              ]}
            />
            {pager}
          </section>
        )
      }
    </Handoff>
  );
}
