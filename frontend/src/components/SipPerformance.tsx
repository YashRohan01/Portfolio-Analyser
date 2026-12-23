import type { Id } from "../api/client";
import { sipsApi } from "../api/sips";
import { Performance } from "./Performance";

export function SipPerformance({ title, valueName, sipId }: { title: string; valueName: string; sipId?: Id }) {
  return (
    <Performance
      title={title}
      valueName={valueName}
      name={`sip-${sipId ?? "all"}`}
      load={({ benchmark, since, until }) => sipsApi.timeline({ sip_id: sipId, benchmark, since, until })}
    >
      <p className="hint">This counts every SIP purchase, as if you had sold none of them.</p>
    </Performance>
  );
}
