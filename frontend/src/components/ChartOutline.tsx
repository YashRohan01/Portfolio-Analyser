const AXIS = 62;
const DATES = 30;
const TOP = 8;
const STEPS = [0, 1, 2, 3];
const BARS = [35, 60, 20, 75, 45, 90, 55, 30, 65, 40, 80, 50];

/** The place of a graph while its data is on the way: the same lines, amounts and dates, with a calm shape in between. */
export function ChartOutline({ height, bars, fill }: { height: number; bars?: boolean; fill?: boolean }) {
  return (
    <div className={fill ? "chart-outline fill" : "chart-outline"} style={fill ? { minHeight: height } : { height }}>
      <div className="chart-outline-lines" style={{ inset: `${TOP}px 0 ${DATES}px ${AXIS}px` }}>
        {STEPS.map((step) => (
          <span key={step} style={{ top: `${(step * 100) / 3}%` }}>
            <b>₹2.5L</b>
          </span>
        ))}
      </div>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ left: AXIS, top: TOP, width: `calc(100% - ${AXIS}px)`, height: `calc(100% - ${TOP + DATES}px)` }}
      >
        {bars ? (
          BARS.map((bar, index) => <rect key={index} x={index * 8.4 + 1} y={100 - bar} width={6} height={bar} />)
        ) : (
          <path d="M0 78 C12 74 18 60 30 62 S48 52 58 44 S78 40 100 18" />
        )}
      </svg>
      <div className="chart-outline-dates" style={{ left: AXIS }}>
        {STEPS.map((step) => (
          <b key={step}>1 Jan</b>
        ))}
      </div>
    </div>
  );
}
