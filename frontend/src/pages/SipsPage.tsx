import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { type Sip, sipsApi } from "../api/sips";
import { HoldingLines } from "../components/HoldingLines";
import { SipPerformance } from "../components/SipPerformance";
import { SipForm } from "../components/SipForm";
import { Button, Empty, ErrorNote, Loading } from "../components/ui";
import { longDate, rupees, signedRupees, tone } from "../lib/format";

export const SIP_STATUS: Record<Sip["status"], string> = {
  ACTIVE: "Running",
  PAUSED: "Paused",
  STOPPED: "Stopped",
  FINISHED: "Finished",
};

export function SipsPage() {
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const sips = useQuery({ queryKey: ["sips"], queryFn: sipsApi.list });
  const started = sips.data?.some((sip) => sip.posted_count > 0);
  return (
    <>
      <header className="page-head">
        <h1>SIPs</h1>
        <Button kind="primary" onClick={() => setAdding(true)}>
          Set up a SIP
        </Button>
      </header>
      <ErrorNote error={sips.error} />
      {sips.isPending && <Loading what="your SIPs" />}
      {sips.data?.length === 0 && (
        <Empty title="No SIPs yet">
          <p>Pick a fund, an amount and how often. You can check and change every purchase date before the SIP is created.</p>
        </Empty>
      )}
      {!!sips.data?.length && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fund</th>
                <th>Plan</th>
                <th>Next purchase</th>
                <th className="num">Invested</th>
                <th className="num">Worth</th>
                <th className="num">Gain</th>
              </tr>
            </thead>
            <tbody>
              {sips.data.map((sip) => {
                const gain = Number(sip.value) - Number(sip.invested);
                return (
                  <tr key={sip.id}>
                    <td>
                      <Link to={`/sips/${sip.id}`}>{sip.scheme_name}</Link>
                      <span className="sub">{SIP_STATUS[sip.status]}</span>
                    </td>
                    <td>
                      {rupees(sip.amount)}
                      <span className="sub">{sip.frequency}</span>
                    </td>
                    <td className="nowrap">{longDate(sip.next_date)}</td>
                    <td className="num">
                      {rupees(sip.invested)}
                      <span className="sub">
                        {sip.posted_count} {sip.posted_count === 1 ? "purchase" : "purchases"}
                      </span>
                    </td>
                    <td className="num">{rupees(sip.value)}</td>
                    <td className={`num ${tone(gain)}`}>{signedRupees(gain)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {started && <SipPerformance title="All SIPs together" valueName="Your SIPs" />}
      {started && <HoldingLines title="Value of each SIP" load={sipsApi.lines} name="sips" />}
      {adding && <SipForm onClose={() => setAdding(false)} onCreated={(sip) => navigate(`/sips/${sip.id}`)} />}
    </>
  );
}
