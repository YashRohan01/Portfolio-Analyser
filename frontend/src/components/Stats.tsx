import { ChartNoAxesCombined, Percent, type LucideIcon, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import type { Summary } from "../api/portfolio";
import { percent, rupees, signedRupees, tone } from "../lib/format";

/** The four figures at the top of the dashboard. */
export function Stats({ summary }: { summary: Summary }) {
  const { total, holding_count: count } = summary;
  const sold = Number(total.realised_gain);
  const income = Number(total.income);
  return (
    <dl className="stats">
      <Stat icon={Wallet} name="Total invested" value={rupees(total.invested)}>
        in {count} {count === 1 ? "investment" : "investments"} you hold
      </Stat>
      <Stat icon={ChartNoAxesCombined} name="Current value" value={rupees(total.value)}>
        <span className={tone(total.unrealised_gain)}>{signedRupees(total.unrealised_gain)}</span> on what you hold
      </Stat>
      <Stat
        icon={Number(total.total_gain) < 0 ? TrendingDown : TrendingUp}
        name="Absolute return"
        value={signedRupees(total.total_gain)}
        color={tone(total.total_gain)}
      >
        <span className={tone(total.total_gain)}>{percent(total.gain_ratio)}</span>
        {sold !== 0 && `, ${signedRupees(sold)} from sales`}
        {income !== 0 && `, ${signedRupees(income)} income`}
      </Stat>
      <Stat icon={Percent} name="Yearly return (XIRR)" value={percent(total.yearly_return)} color={tone(total.yearly_return)}>
        counts when each amount went in
      </Stat>
    </dl>
  );
}

type StatProps = { icon: LucideIcon; name: string; value: string; color?: string; children: ReactNode };

export function Stat({ icon: Icon, name, value, color = "", children }: StatProps) {
  return (
    <div className="card stat">
      <span className="stat-icon">
        <Icon size={20} aria-hidden />
      </span>
      <div>
        <dt>{name}</dt>
        <dd className={`stat-value ${color}`}>{value}</dd>
        <dd className="sub">{children}</dd>
      </div>
    </div>
  );
}
