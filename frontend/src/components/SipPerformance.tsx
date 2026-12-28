import type { Id } from "../api/client";
import { type SipKind, sipsApi } from "../api/sips";
import { Performance } from "./Performance";

type Props = { title: string; valueName: string; /** One SIP, or all of one kind. */ sipId?: Id; kind?: SipKind };

export function SipPerformance({ title, valueName, sipId, kind }: Props) {
  return (
    <Performance
      title={title}
      valueName={valueName}
      name={`sip-${sipId ?? kind ?? "all"}`}
      load={({ benchmark, since, until }) => sipsApi.timeline({ sip_id: sipId, kind, benchmark, since, until })}
    >
      <p className="hint">This counts every SIP purchase, as if you had sold none of them.</p>
    </Performance>
  );
}
