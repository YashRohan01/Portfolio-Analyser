import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Empty, ErrorNote, Loading } from "../components/ui";

export function PortfolioPage() {
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings() });
  return (
    <Page title="My portfolio">
      <ErrorNote error={holdings.error} />
      {holdings.isPending && <Loading what="your portfolio" />}
      {holdings.data?.length === 0 && (
        <Empty title="Your portfolio is empty">
          <p>Add a transaction from the dashboard, or set up a SIP.</p>
        </Empty>
      )}
      {!!holdings.data?.length && (
        <>
          <section className="card">
            <HoldingsTable holdings={holdings.data} detailed />
          </section>
          <HoldingLines title="Value of each holding" />
          <Allocation />
        </>
      )}
    </Page>
  );
}
